package example.circle.reservation;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.YearMonth;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * 部屋と自分たちの予約の表を読み書きする。SQL の値は必ず「:名前」で渡す（文字をつなげて SQL を作らない）。
 */
@Repository
public class ReservationRepository {

	private static final String SELECT = """
			SELECT r.id, r.room_id, rm.name AS room_name, r.activity_id, a.title AS activity_title, r.reserved_on,
			       r.start_time, r.end_time, r.status, r.fee, r.version,
			       (SELECT count(*) FROM expenses e WHERE e.reservation_id = r.id) AS expense_count
			FROM reservations r
			JOIN rooms rm ON rm.id = r.room_id
			JOIN activities a ON a.id = r.activity_id
			WHERE r.owner = 'OWN'
			""";

	private static final String ORDER = " ORDER BY r.reserved_on, r.start_time, r.id";

	private final JdbcClient jdbc;

	public ReservationRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public List<Reservation.Room> rooms() {
		return jdbc.sql("SELECT id, name, capacity, fee_per_2h FROM rooms ORDER BY capacity, id")
			.query((rs, n) -> new Reservation.Room(rs.getLong("id"), rs.getString("name"), rs.getInt("capacity"),
					rs.getInt("fee_per_2h")))
			.list();
	}

	public Optional<Reservation.Room> findRoom(long id) {
		return jdbc.sql("SELECT id, name, capacity, fee_per_2h FROM rooms WHERE id = :id")
			.param("id", id)
			.query((rs, n) -> new Reservation.Room(rs.getLong("id"), rs.getString("name"), rs.getInt("capacity"),
					rs.getInt("fee_per_2h")))
			.optional();
	}

	/** 活動が中止かを読む（無ければ空）。同時に中止にされないよう、読む間は他の変更を止める */
	public Optional<Boolean> activityCancelled(long activityId) {
		return jdbc.sql("SELECT cancelled FROM activities WHERE id = :id FOR SHARE")
			.param("id", activityId)
			.query(Boolean.class)
			.optional();
	}

	public Optional<Reservation> find(long id) {
		return jdbc.sql(SELECT + " AND r.id = :id").param("id", id).query(ReservationRepository::map).optional();
	}

	/** 月の予約（予約の日付が、その月のもの） */
	public List<Reservation> listMonth(YearMonth month) {
		return jdbc.sql(SELECT + " AND r.reserved_on >= :from AND r.reserved_on < :to" + ORDER)
			.param("from", month.atDay(1))
			.param("to", month.plusMonths(1).atDay(1))
			.query(ReservationRepository::map)
			.list();
	}

	/** その日の、自分たちの有効な予約（申請中・確定）。空きの表に使う（D-51） */
	public List<Reservation> listActiveOn(LocalDate day) {
		return jdbc.sql(SELECT + " AND r.reserved_on = :day AND r.status IN ('PENDING', 'CONFIRMED')" + ORDER)
			.param("day", day)
			.query(ReservationRepository::map)
			.list();
	}

	public List<Reservation> listByActivity(long activityId) {
		return jdbc.sql(SELECT + " AND r.activity_id = :activityId" + ORDER)
			.param("activityId", activityId)
			.query(ReservationRepository::map)
			.list();
	}

	/**
	 * 新しく登録して、id を返す。有効な予約がもうあれば DuplicateKeyException、活動が無ければ
	 * DataIntegrityViolationException を、DB が出す。
	 */
	public long insert(long activityId, long roomId, LocalDate reservedOn, LocalTime start, LocalTime end, int fee) {
		return jdbc.sql("""
				INSERT INTO reservations (room_id, activity_id, owner, reserved_on, start_time, end_time, status, fee)
				VALUES (:roomId, :activityId, 'OWN', :reservedOn, :start, :end, 'PENDING', :fee)
				RETURNING id
				""")
			.param("roomId", roomId)
			.param("activityId", activityId)
			.param("reservedOn", reservedOn)
			.param("start", start)
			.param("end", end)
			.param("fee", fee)
			.query(Long.class)
			.single();
	}

	/** 版の番号が合い、有効（申請中・確定）なときだけ直す。直した数を返す */
	public int update(long id, int version, long roomId, LocalDate reservedOn, LocalTime start, LocalTime end, int fee) {
		return jdbc.sql("""
				UPDATE reservations SET room_id = :roomId, reserved_on = :reservedOn, start_time = :start,
				       end_time = :end, fee = :fee, version = version + 1
				WHERE id = :id AND owner = 'OWN' AND version = :version AND status IN ('PENDING', 'CONFIRMED')
				""")
			.param("id", id)
			.param("version", version)
			.param("roomId", roomId)
			.param("reservedOn", reservedOn)
			.param("start", start)
			.param("end", end)
			.param("fee", fee)
			.update();
	}

	/** 版の番号と、今の状態が合うときだけ、状態を変える。変えた数を返す */
	public int updateStatus(long id, int version, ReservationStatus from, ReservationStatus to) {
		return jdbc.sql("""
				UPDATE reservations SET status = :to, version = version + 1
				WHERE id = :id AND owner = 'OWN' AND version = :version AND status = :from
				""")
			.param("id", id)
			.param("version", version)
			.param("from", from.name())
			.param("to", to.name())
			.update();
	}

	private static Reservation map(ResultSet rs, int rowNum) throws SQLException {
		return new Reservation(rs.getLong("id"), rs.getLong("room_id"), rs.getString("room_name"),
				rs.getLong("activity_id"), rs.getString("activity_title"), rs.getObject("reserved_on", LocalDate.class),
				rs.getObject("start_time", LocalTime.class), rs.getObject("end_time", LocalTime.class),
				ReservationStatus.valueOf(rs.getString("status")), rs.getInt("fee"), rs.getInt("version"),
				rs.getInt("expense_count"), List.of());
	}

	// ---- 警告の判定に使う読み取り（R-5・D-46〜D-48）。「重なる」は 開始 < 相手の終了 かつ 相手の開始 < 終了（D-47） ----

	/** その日が、全部の部屋、またはその部屋の利用不可日か（D-48）。理由を返す（理由が空なら空文字） */
	public List<String> closedReasons(long roomId, LocalDate on) {
		return jdbc.sql("""
				SELECT coalesce(reason, '') FROM closed_days
				WHERE closed_on = :on AND (room_id IS NULL OR room_id = :roomId)
				ORDER BY room_id NULLS FIRST
				""")
			.param("on", on)
			.param("roomId", roomId)
			.query(String.class)
			.list();
	}

	/** 部屋の行を、トランザクションが終わるまで押さえる（同じ部屋への保存を 1 つずつにして、重なりの確認をすり抜けさせない。D-70） */
	public void lockRoom(long roomId) {
		jdbc.sql("SELECT id FROM rooms WHERE id = :id FOR NO KEY UPDATE").param("id", roomId).query(Long.class).optional();
	}

	/** 同じ部屋・日で時間が重なる他団体の予約（団体名・メモ、開始、終了）。excludeId の予約（自分自身）は数えない */
	public List<Overlap> otherOverlaps(long roomId, LocalDate on, LocalTime start, LocalTime end, long excludeId) {
		return jdbc.sql("""
				SELECT coalesce(label, '') AS label, start_time, end_time FROM reservations
				WHERE owner = 'OTHER' AND id <> :excludeId AND room_id = :roomId AND reserved_on = :on
				  AND start_time < :end AND :start < end_time
				ORDER BY start_time, id
				""")
			.param("excludeId", excludeId)
			.param("roomId", roomId)
			.param("on", on)
			.param("start", start)
			.param("end", end)
			.query((rs, n) -> new Overlap(rs.getString("label"), rs.getObject("start_time", LocalTime.class),
					rs.getObject("end_time", LocalTime.class)))
			.list();
	}

	/** 同じ部屋・日で時間が重なる、自分たちの有効な予約（申請中・確定）。excludeId の予約（自分自身）は数えない */
	public List<Overlap> ownOverlaps(long roomId, LocalDate on, LocalTime start, LocalTime end, long excludeId) {
		return jdbc.sql("""
				SELECT a.title AS label, r.start_time, r.end_time FROM reservations r
				JOIN activities a ON a.id = r.activity_id
				WHERE r.owner = 'OWN' AND r.status IN ('PENDING', 'CONFIRMED') AND r.id <> :excludeId
				  AND r.room_id = :roomId AND r.reserved_on = :on
				  AND r.start_time < :end AND :start < r.end_time
				ORDER BY r.start_time, r.id
				""")
			.param("excludeId", excludeId)
			.param("roomId", roomId)
			.param("on", on)
			.param("start", start)
			.param("end", end)
			.query((rs, n) -> new Overlap(rs.getString("label"), rs.getObject("start_time", LocalTime.class),
					rs.getObject("end_time", LocalTime.class)))
			.list();
	}

	/** 出席予定人数（D-3: 欠席にしなかった人は出席とみなす） */
	public int attendingCount(long activityId) {
		return jdbc.sql("SELECT count(*) FROM attendances WHERE activity_id = :id AND absent = false")
			.param("id", activityId)
			.query(Integer.class)
			.single();
	}

	/** 申請中の予約の数と、一番早い（日付、同じなら id の小さい）予約。無ければ空（帯に使う。H-2・D-53） */
	public Optional<PendingSummary> pendingSummary() {
		return jdbc.sql("""
				SELECT count(*) OVER () AS total, r.activity_id, a.title, r.reserved_on
				FROM reservations r
				JOIN activities a ON a.id = r.activity_id
				WHERE r.owner = 'OWN' AND r.status = 'PENDING'
				ORDER BY r.reserved_on, r.id
				LIMIT 1
				""")
			.query((rs, n) -> new PendingSummary(rs.getInt("total"), rs.getLong("activity_id"), rs.getString("title"),
					rs.getObject("reserved_on", LocalDate.class)))
			.optional();
	}

	public record PendingSummary(int count, long activityId, String activityTitle, LocalDate earliestOn) {
	}

	/** 活動の日付・時刻（予約とのずれの判定に使う。R-7）。活動が無ければ空 */
	public Optional<Schedule> activitySchedule(long activityId) {
		return jdbc.sql("SELECT held_on, start_time, end_time FROM activities WHERE id = :id")
			.param("id", activityId)
			.query((rs, n) -> new Schedule(rs.getObject("held_on", LocalDate.class),
					rs.getObject("start_time", LocalTime.class), rs.getObject("end_time", LocalTime.class)))
			.optional();
	}

	public record Schedule(LocalDate on, LocalTime start, LocalTime end) {
	}

	/** 重なった相手 1 件。label は団体名やメモ・活動の題名 */
	public record Overlap(String label, LocalTime start, LocalTime end) {
	}

}
