package example.circle.member;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * メンバーの表を読み書きする。SQL の値は必ず「:名前」で渡す（文字をつなげて SQL を作らない）。
 */
@Repository
public class MemberRepository {

	private static final String COLUMNS = "id, name, joined_on, status, memo, version";

	/** 並び順: 在籍 → 休止 → 退会、同じ状態の中は登録の順 */
	private static final String ORDER = " ORDER BY CASE status WHEN 'ACTIVE' THEN 0 WHEN 'PAUSED' THEN 1 ELSE 2 END, id";

	private final JdbcClient jdbc;

	public MemberRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public List<Member> findAll() {
		return jdbc.sql("SELECT " + COLUMNS + " FROM members" + ORDER).query(MemberRepository::map).list();
	}

	public List<Member> findByStatuses(Collection<MemberStatus> statuses) {
		List<String> names = statuses.stream().map(Enum::name).toList();
		return jdbc.sql("SELECT " + COLUMNS + " FROM members WHERE status IN (:statuses)" + ORDER)
			.param("statuses", names)
			.query(MemberRepository::map)
			.list();
	}

	public Optional<Member> findById(long id) {
		return jdbc.sql("SELECT " + COLUMNS + " FROM members WHERE id = :id")
			.param("id", id)
			.query(MemberRepository::map)
			.optional();
	}

	public Member insert(String name, LocalDate joinedOn, String memo) {
		return jdbc.sql("INSERT INTO members (name, joined_on, memo) VALUES (:name, :joinedOn, :memo) RETURNING "
				+ COLUMNS)
			.param("name", name)
			.param("joinedOn", joinedOn)
			.param("memo", memo)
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

	private static Member map(ResultSet rs, int rowNum) throws SQLException {
		return new Member(rs.getLong("id"), rs.getString("name"), rs.getObject("joined_on", LocalDate.class),
				MemberStatus.valueOf(rs.getString("status")), rs.getString("memo"), rs.getInt("version"), null);
	}

}
