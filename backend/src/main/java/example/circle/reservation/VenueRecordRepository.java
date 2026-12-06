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
 * 他団体の予約（reservations の owner = 'OTHER'）と、利用不可日（closed_days）の表を読み書きする。
 * SQL の値は必ず「:名前」で渡す。
 */
@Repository
public class VenueRecordRepository {

	private static final String OTHER_SELECT = """
			SELECT r.id, r.room_id, rm.name AS room_name, r.reserved_on, r.start_time, r.end_time, r.label, r.version
			FROM reservations r
			JOIN rooms rm ON rm.id = r.room_id
			WHERE r.owner = 'OTHER'
			""";

	private static final String CLOSED_SELECT = """
			SELECT c.id, c.room_id, rm.name AS room_name, c.closed_on, c.reason, c.version
			FROM closed_days c
			LEFT JOIN rooms rm ON rm.id = c.room_id
			WHERE TRUE
			""";

	private final JdbcClient jdbc;

	public VenueRecordRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public Optional<OtherReservation> findOther(long id) {
		return jdbc.sql(OTHER_SELECT + " AND r.id = :id").param("id", id).query(VenueRecordRepository::mapOther).optional();
	}

	public List<OtherReservation> listOther(YearMonth month) {
		return jdbc
			.sql(OTHER_SELECT + " AND r.reserved_on >= :from AND r.reserved_on < :to"
					+ " ORDER BY r.reserved_on, r.start_time, r.id")
			.param("from", month.atDay(1))
			.param("to", month.plusMonths(1).atDay(1))
			.query(VenueRecordRepository::mapOther)
			.list();
	}

	public long insertOther(long roomId, LocalDate reservedOn, LocalTime start, LocalTime end, String label) {
		return jdbc.sql("""
				INSERT INTO reservations (room_id, owner, reserved_on, start_time, end_time, label)
				VALUES (:roomId, 'OTHER', :reservedOn, :start, :end, :label)
				RETURNING id
				""")
			.param("roomId", roomId)
			.param("reservedOn", reservedOn)
			.param("start", start)
			.param("end", end)
			.param("label", label)
			.query(Long.class)
			.single();
	}

	/** 版の番号が合うときだけ直す。直した数を返す */
	public int updateOther(long id, int version, long roomId, LocalDate reservedOn, LocalTime start, LocalTime end,
			String label) {
		return jdbc.sql("""
				UPDATE reservations SET room_id = :roomId, reserved_on = :reservedOn, start_time = :start,
				       end_time = :end, label = :label, version = version + 1
				WHERE id = :id AND owner = 'OTHER' AND version = :version
				""")
			.param("id", id)
			.param("version", version)
			.param("roomId", roomId)
			.param("reservedOn", reservedOn)
			.param("start", start)
			.param("end", end)
			.param("label", label)
			.update();
	}

	public int deleteOther(long id, int version) {
		return jdbc.sql("DELETE FROM reservations WHERE id = :id AND owner = 'OTHER' AND version = :version")
			.param("id", id)
			.param("version", version)
			.update();
	}

	public Optional<ClosedDay> findClosed(long id) {
		return jdbc.sql(CLOSED_SELECT + " AND c.id = :id").param("id", id).query(VenueRecordRepository::mapClosed).optional();
	}

	public List<ClosedDay> listClosed(YearMonth month) {
		return jdbc
			.sql(CLOSED_SELECT + " AND c.closed_on >= :from AND c.closed_on < :to ORDER BY c.closed_on, c.room_id NULLS FIRST, c.id")
			.param("from", month.atDay(1))
			.param("to", month.plusMonths(1).atDay(1))
			.query(VenueRecordRepository::mapClosed)
			.list();
	}

	/** その日の、他団体の予約（空きの表に使う。D-51） */
	public List<OtherReservation> listOtherOn(LocalDate day) {
		return jdbc.sql(OTHER_SELECT + " AND r.reserved_on = :day ORDER BY r.start_time, r.id")
			.param("day", day)
			.query(VenueRecordRepository::mapOther)
			.list();
	}

	/** その日の利用不可日（全部の部屋のものも含む） */
	public List<ClosedDay> listClosedOn(LocalDate day) {
		return jdbc.sql(CLOSED_SELECT + " AND c.closed_on = :day ORDER BY c.room_id NULLS FIRST, c.id")
			.param("day", day)
			.query(VenueRecordRepository::mapClosed)
			.list();
	}

	/** 登録して id を返す。同じ日・同じ範囲がもうあれば DuplicateKeyException を、DB が出す */
	public long insertClosed(Long roomId, LocalDate closedOn, String reason) {
		return jdbc.sql("""
				INSERT INTO closed_days (room_id, closed_on, reason) VALUES (:roomId, :closedOn, :reason)
				RETURNING id
				""")
			.param("roomId", roomId)
			.param("closedOn", closedOn)
			.param("reason", reason)
			.query(Long.class)
			.single();
	}

	public int deleteClosed(long id, int version) {
		return jdbc.sql("DELETE FROM closed_days WHERE id = :id AND version = :version")
			.param("id", id)
			.param("version", version)
			.update();
	}

	private static OtherReservation mapOther(ResultSet rs, int rowNum) throws SQLException {
		return new OtherReservation(rs.getLong("id"), rs.getLong("room_id"), rs.getString("room_name"),
				rs.getObject("reserved_on", LocalDate.class), rs.getObject("start_time", LocalTime.class),
				rs.getObject("end_time", LocalTime.class), rs.getString("label"), rs.getInt("version"));
	}

	private static ClosedDay mapClosed(ResultSet rs, int rowNum) throws SQLException {
		long roomId = rs.getLong("room_id");
		Long room = rs.wasNull() ? null : roomId;
		return new ClosedDay(rs.getLong("id"), room, rs.getString("room_name"), rs.getObject("closed_on", LocalDate.class),
				rs.getString("reason"), rs.getInt("version"));
	}

}
