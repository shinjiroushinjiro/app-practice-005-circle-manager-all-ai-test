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
			       r.start_time, r.end_time, r.status, r.fee, r.version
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
				ReservationStatus.valueOf(rs.getString("status")), rs.getInt("fee"), rs.getInt("version"));
	}

}
