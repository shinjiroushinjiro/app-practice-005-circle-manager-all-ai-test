package example.circle.member;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import example.circle.common.TimeConfig;

/**
 * メンバーの表を読み書きする。SQL の値は必ず「:名前」で渡す（文字をつなげて SQL を作らない）。
 */
@Repository
public class MemberRepository {

	/**
	 * 最後に出席した日（M-4・D-19）: 欠席でない・中止でない・日が過ぎた（昨日まで）活動の、いちばん新しい日。
	 * 「:today」を使うので、COLUMNS を使う SQL には必ず today を渡す。
	 */
	private static final String LAST_ATTENDED = "(SELECT max(a.held_on) FROM attendances t"
			+ " JOIN activities a ON a.id = t.activity_id WHERE t.member_id = members.id"
			+ " AND NOT t.absent AND NOT a.cancelled AND a.held_on < :today) AS last_attended_on";

	private static final String COLUMNS = "id, name, joined_on, status, memo, version, " + LAST_ATTENDED;

	/** 並び順: 在籍 → 休止 → 退会、同じ状態の中は登録の順 */
	private static final String ORDER = " ORDER BY CASE status WHEN 'ACTIVE' THEN 0 WHEN 'PAUSED' THEN 1 ELSE 2 END, id";

	private final JdbcClient jdbc;

	private final Clock clock;

	public MemberRepository(JdbcClient jdbc, Clock clock) {
		this.jdbc = jdbc;
		this.clock = clock;
	}

	public List<Member> findAll() {
		return jdbc.sql("SELECT " + COLUMNS + " FROM members" + ORDER)
			.param("today", today())
			.query(MemberRepository::map)
			.list();
	}

	public List<Member> findByStatuses(Collection<MemberStatus> statuses) {
		List<String> names = statuses.stream().map(Enum::name).toList();
		return jdbc.sql("SELECT " + COLUMNS + " FROM members WHERE status IN (:statuses)" + ORDER)
			.param("statuses", names)
			.param("today", today())
			.query(MemberRepository::map)
			.list();
	}

	public Optional<Member> findById(long id) {
		return jdbc.sql("SELECT " + COLUMNS + " FROM members WHERE id = :id")
			.param("id", id)
			.param("today", today())
			.query(MemberRepository::map)
			.optional();
	}

	public Member insert(String name, LocalDate joinedOn, String memo) {
		return jdbc.sql("INSERT INTO members (name, joined_on, memo) VALUES (:name, :joinedOn, :memo) RETURNING "
				+ COLUMNS)
			.param("name", name)
			.param("joinedOn", joinedOn)
			.param("memo", memo)
			.param("today", today())
			.query(MemberRepository::map)
			.single();
	}

	/** 版の番号が合うときだけ直す。直せなかったら空（古い画面か、消された） */
	public Optional<Member> update(long id, int version, String name, LocalDate joinedOn, String memo) {
		return jdbc.sql("UPDATE members SET name = :name, joined_on = :joinedOn, memo = :memo, version = version + 1"
				+ " WHERE id = :id AND version = :version RETURNING " + COLUMNS)
			.param("name", name)
			.param("joinedOn", joinedOn)
			.param("memo", memo)
			.param("id", id)
			.param("version", version)
			.param("today", today())
			.query(MemberRepository::map)
			.optional();
	}

	/** 版の番号が合い、退会していないときだけ状態を変える */
	public Optional<Member> updateStatus(long id, int version, MemberStatus status) {
		return jdbc.sql("UPDATE members SET status = :status, version = version + 1"
				+ " WHERE id = :id AND version = :version AND status <> 'LEFT' RETURNING " + COLUMNS)
			.param("status", status.name())
			.param("id", id)
			.param("version", version)
			.param("today", today())
			.query(MemberRepository::map)
			.optional();
	}

	/** 版の番号が合うときだけ消す。消した数（0 か 1）を返す */
	public int delete(long id, int version) {
		return jdbc.sql("DELETE FROM members WHERE id = :id AND version = :version")
			.param("id", id)
			.param("version", version)
			.update();
	}

	/**
	 * 1 年分の、月ごとの出席回数と対象回数（A-8・D-19・D-20）。出席も対象も無い月は返さない。
	 * 対象は、対象者になった活動のうち、中止でなく日が過ぎた（昨日まで）もの。
	 */
	public List<Participation.Month> participationByMonth(long memberId, int year) {
		return jdbc.sql("""
				SELECT extract(month FROM a.held_on)::int AS month,
				       count(*) FILTER (WHERE NOT t.absent) AS attended, count(*) AS target
				FROM attendances t JOIN activities a ON a.id = t.activity_id
				WHERE t.member_id = :memberId AND NOT a.cancelled AND a.held_on < :today
				  AND a.held_on >= :from AND a.held_on < :to
				GROUP BY 1 ORDER BY 1
				""")
			.param("memberId", memberId)
			.param("today", today())
			.param("from", LocalDate.of(year, 1, 1))
			.param("to", LocalDate.of(year + 1, 1, 1))
			.query((rs, n) -> new Participation.Month(rs.getInt("month"), rs.getInt("attended"), rs.getInt("target")))
			.list();
	}

	private LocalDate today() {
		return TimeConfig.today(clock);
	}

	private static Member map(ResultSet rs, int rowNum) throws SQLException {
		return new Member(rs.getLong("id"), rs.getString("name"), rs.getObject("joined_on", LocalDate.class),
				MemberStatus.valueOf(rs.getString("status")), rs.getString("memo"), rs.getInt("version"),
				rs.getObject("last_attended_on", LocalDate.class));
	}

}
