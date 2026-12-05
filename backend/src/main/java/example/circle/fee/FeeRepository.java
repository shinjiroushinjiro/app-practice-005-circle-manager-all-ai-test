package example.circle.fee;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import example.circle.member.MemberStatus;

/**
 * 月会費の設定と支払いの表を読み書きする。SQL の値は必ず「:名前」で渡す（文字をつなげて SQL を作らない）。
 */
@Repository
public class FeeRepository {

	private final JdbcClient jdbc;

	public FeeRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public FeeSettings settings() {
		return jdbc.sql("SELECT monthly_fee, version FROM settings WHERE id = 1")
			.query((rs, n) -> new FeeSettings(rs.getInt("monthly_fee"), rs.getInt("version")))
			.single();
	}

	/**
	 * 設定を読み、記録が終わるまで変えさせない（共有の鍵）。
	 * 支払いの記録と、月会費の変更が同時に起きても、記録の金額と、確かめた版の番号が食い違わないようにする。
	 */
	public FeeSettings settingsForShare() {
		return jdbc.sql("SELECT monthly_fee, version FROM settings WHERE id = 1 FOR SHARE")
			.query((rs, n) -> new FeeSettings(rs.getInt("monthly_fee"), rs.getInt("version")))
			.single();
	}

	/** 版の番号が合うときだけ変える。変えられなかったら空（古い画面） */
	public Optional<FeeSettings> updateSettings(int monthlyFee, int version) {
		return jdbc.sql("UPDATE settings SET monthly_fee = :fee, version = version + 1"
				+ " WHERE id = 1 AND version = :version RETURNING monthly_fee, version")
			.param("fee", monthlyFee)
			.param("version", version)
			.query((rs, n) -> new FeeSettings(rs.getInt("monthly_fee"), rs.getInt("version")))
			.optional();
	}

	/** 支払いを記録し、番号を返す。同じ人・同じ月がすでにあれば、DB が断る（DuplicateKeyException） */
	public long insertPayment(long memberId, YearMonth month, LocalDate receivedOn, int amount) {
		return jdbc.sql("INSERT INTO fee_payments (member_id, target_month, received_on, amount)"
				+ " VALUES (:memberId, :month, :receivedOn, :amount) RETURNING id")
			.param("memberId", memberId)
			.param("month", month.atDay(1))
			.param("receivedOn", receivedOn)
			.param("amount", amount)
			.query(Long.class)
			.single();
	}

	/** メンバーが居るか */
	public boolean memberExists(long memberId) {
		return jdbc.sql("SELECT count(*) FROM members WHERE id = :id").param("id", memberId).query(Long.class).single() > 0;
	}

	/** メンバーごとの支払いの履歴（F-5）。新しい月から */
	public List<MemberPayment> paymentsOfMember(long memberId) {
		return jdbc.sql("""
				SELECT id, target_month, received_on, amount FROM fee_payments
				WHERE member_id = :memberId ORDER BY target_month DESC
				""")
			.param("memberId", memberId)
			.query((rs, n) -> new MemberPayment(rs.getLong("id"),
					YearMonth.from(rs.getObject("target_month", LocalDate.class)),
					rs.getObject("received_on", LocalDate.class), rs.getInt("amount")))
			.list();
	}

	/** 支払いの記録を本当に消す（F-6）。番号と人の両方が合うときだけ。消した数（0 か 1）を返す */
	public int deletePayment(long id, long memberId) {
		return jdbc.sql("DELETE FROM fee_payments WHERE id = :id AND member_id = :memberId")
			.param("id", id)
			.param("memberId", memberId)
			.update();
	}

	/** その月に、出席したか参加予定の活動（中止でない・欠席でない）の数。0 なら「集めない」月（D-24） */
	public long countChargeable(long memberId, YearMonth month) {
		return jdbc.sql("""
				SELECT count(*) FROM attendances t JOIN activities a ON a.id = t.activity_id
				WHERE t.member_id = :memberId AND NOT t.absent AND NOT a.cancelled
				  AND a.held_on BETWEEN :from AND :to
				""")
			.param("memberId", memberId)
			.param("from", month.atDay(1))
			.param("to", month.atEndOfMonth())
			.query(Long.class)
			.single();
	}

	/** その月の活動（列） */
	public List<FeeMonth.Day> activitiesOf(YearMonth month) {
		return jdbc.sql("""
				SELECT id, held_on, title, cancelled FROM activities
				WHERE held_on BETWEEN :from AND :to ORDER BY held_on, start_time, id
				""")
			.param("from", month.atDay(1))
			.param("to", month.atEndOfMonth())
			.query((rs, n) -> new FeeMonth.Day(rs.getLong("id"), rs.getObject("held_on", LocalDate.class),
					rs.getString("title"), rs.getBoolean("cancelled")))
			.list();
	}

	/** その月の活動の対象者と、その月の支払いがある人（行）。並びはメンバーの登録の順 */
	public List<MemberRow> membersOf(YearMonth month) {
		return jdbc.sql("""
				SELECT m.id, m.name, m.status FROM members m
				WHERE m.id IN (SELECT t.member_id FROM attendances t JOIN activities a ON a.id = t.activity_id
				               WHERE a.held_on BETWEEN :from AND :to)
				   OR m.id IN (SELECT p.member_id FROM fee_payments p WHERE p.target_month = :from)
				ORDER BY m.id
				""")
			.param("from", month.atDay(1))
			.param("to", month.atEndOfMonth())
			.query((rs, n) -> new MemberRow(rs.getLong("id"), rs.getString("name"),
					MemberStatus.valueOf(rs.getString("status"))))
			.list();
	}

	/** その月の出欠（どの活動に、誰が対象で、欠席か） */
	public List<AttendanceRow> attendancesOf(YearMonth month) {
		return jdbc.sql("""
				SELECT t.activity_id, t.member_id, t.absent FROM attendances t JOIN activities a ON a.id = t.activity_id
				WHERE a.held_on BETWEEN :from AND :to
				""")
			.param("from", month.atDay(1))
			.param("to", month.atEndOfMonth())
			.query((rs, n) -> new AttendanceRow(rs.getLong("activity_id"), rs.getLong("member_id"),
					rs.getBoolean("absent")))
			.list();
	}

	/** その月を対象にした支払い */
	public List<PaymentRow> paymentsOf(YearMonth month) {
		return jdbc.sql("SELECT id, member_id, received_on, amount FROM fee_payments WHERE target_month = :month")
			.param("month", month.atDay(1))
			.query((rs, n) -> new PaymentRow(rs.getLong("member_id"), new FeeMonth.Payment(rs.getLong("id"),
					rs.getObject("received_on", LocalDate.class), rs.getInt("amount"))))
			.list();
	}

	/** 履歴の 1 行（F-5） */
	public record MemberPayment(long id, YearMonth targetMonth, LocalDate receivedOn, int amount) {
	}

	public record MemberRow(long id, String name, MemberStatus status) {
	}

	public record AttendanceRow(long activityId, long memberId, boolean absent) {
	}

	public record PaymentRow(long memberId, FeeMonth.Payment payment) {
	}

}
