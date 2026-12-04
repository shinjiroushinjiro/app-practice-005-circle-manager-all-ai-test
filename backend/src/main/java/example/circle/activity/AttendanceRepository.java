package example.circle.activity;

import java.time.LocalDate;
import java.util.List;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import example.circle.member.MemberStatus;

/**
 * 出欠の表を読み書きする（A-2・A-3・A-6）。
 * 「まだ来ていない活動」は、今日を含む（held_on >= 今日。D-14）。
 * 入会日と同じ日の活動も対象にする（held_on >= 入会日。D-15）。
 */
@Repository
public class AttendanceRepository {

	/** 順番待ちの鍵の番号（このアプリの中で、ほかと重ならない数） */
	private static final long TARGETS_LOCK = 30_001L;

	private final JdbcClient jdbc;

	public AttendanceRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/**
	 * 対象者を決める処理どうしを、1 つずつ順に行う（トランザクションが終わるまで待たせる）。
	 * 活動の追加と、メンバーの追加・在籍に戻すが同時に起きると、互いに相手の書きかけが見えず、対象者が抜けるため（#30 のレビュー）。
	 */
	public void lockTargets() {
		jdbc.sql("SELECT pg_advisory_xact_lock(:key)").param("key", TARGETS_LOCK).query(Object.class).single();
	}

	/** 活動を作った時: その時点で在籍し、活動の日までに入会した人を対象にする（A-2） */
	public void insertForNewActivity(long activityId, LocalDate heldOn) {
		jdbc.sql("""
				INSERT INTO attendances (activity_id, member_id)
				SELECT :activityId, m.id FROM members m
				WHERE m.status = 'ACTIVE' AND m.joined_on <= :heldOn
				""")
			.param("activityId", activityId)
			.param("heldOn", heldOn)
			.update();
	}

	/** メンバーを、まだ来ていない活動（入会日以降）の対象に足す。すでに対象なら、そのまま（欠席の印も消さない） */
	public void addFutureForMember(long memberId, LocalDate today) {
		jdbc.sql("""
				INSERT INTO attendances (activity_id, member_id)
				SELECT a.id, m.id FROM activities a JOIN members m ON m.id = :memberId
				WHERE a.held_on >= :today AND a.held_on >= m.joined_on
				ON CONFLICT (activity_id, member_id) DO NOTHING
				""")
			.param("memberId", memberId)
			.param("today", today)
			.update();
	}

	/** メンバーを、まだ来ていない活動の対象から外す（休止・退会。D-16）。過去の活動は変えない */
	public void removeFutureForMember(long memberId, LocalDate today) {
		jdbc.sql("""
				DELETE FROM attendances t USING activities a
				WHERE t.activity_id = a.id AND t.member_id = :memberId AND a.held_on >= :today
				""")
			.param("memberId", memberId)
			.param("today", today)
			.update();
	}

	/** 入会日を後ろへ直した時: まだ来ていない活動のうち、入会日より前のものから外す */
	public void removeFutureBeforeJoined(long memberId, LocalDate today) {
		jdbc.sql("""
				DELETE FROM attendances t USING activities a, members m
				WHERE t.activity_id = a.id AND m.id = t.member_id AND t.member_id = :memberId
				  AND a.held_on >= :today AND a.held_on < m.joined_on
				""")
			.param("memberId", memberId)
			.param("today", today)
			.update();
	}

	/** 欠席の印を付け外しする。対象者でなければ 0 を返す */
	public int setAbsent(long activityId, long memberId, boolean absent) {
		return jdbc.sql("UPDATE attendances SET absent = :absent WHERE activity_id = :activityId AND member_id = :memberId")
			.param("absent", absent)
			.param("activityId", activityId)
			.param("memberId", memberId)
			.update();
	}

	/** 活動の出欠の表。並びはメンバーの登録の順 */
	public List<ActivityDetail.Attendance> listForActivity(long activityId) {
		return jdbc.sql("""
				SELECT m.id, m.name, m.status, t.absent FROM attendances t JOIN members m ON m.id = t.member_id
				WHERE t.activity_id = :activityId ORDER BY m.id
				""")
			.param("activityId", activityId)
			.query((rs, n) -> new ActivityDetail.Attendance(rs.getLong("id"), rs.getString("name"),
					MemberStatus.valueOf(rs.getString("status")), rs.getBoolean("absent")))
			.list();
	}

}
