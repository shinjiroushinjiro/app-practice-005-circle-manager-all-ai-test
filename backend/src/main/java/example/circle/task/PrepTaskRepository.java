package example.circle.task;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * 準備タスクの表を読み書きする。SQL の値は必ず「:名前」で渡す（文字をつなげて SQL を作らない）。
 * 直す・消すは、版の番号が合うときだけ行い、その活動の id を返す（返事に、その活動のタスク全部を返すため）。
 */
@Repository
public class PrepTaskRepository {

	/** 未完了の準備がある活動と、その未完了の数 */
	public record OpenPrep(long activityId, LocalDate heldOn, String title, int openCount) {
	}

	private static final String COLUMNS = "id, activity_id, content, done, version";

	private final JdbcClient jdbc;

	public PrepTaskRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** 活動のタスク。作った順（D-29） */
	public List<PrepTask> listOfActivity(long activityId) {
		return jdbc.sql("SELECT " + COLUMNS + " FROM prep_tasks WHERE activity_id = :activityId ORDER BY id")
			.param("activityId", activityId)
			.query(PrepTaskRepository::map)
			.list();
	}

	/** 日付が from 〜 to（両方を含む）の、中止でない活動で、未完了の準備があるもの。日付の近い順（D-31） */
	public List<OpenPrep> openPrepBetween(LocalDate from, LocalDate to) {
		return jdbc.sql("""
				SELECT a.id, a.held_on, a.title, count(*) AS open_count
				FROM activities a
				JOIN prep_tasks p ON p.activity_id = a.id
				WHERE NOT a.cancelled AND NOT p.done AND a.held_on BETWEEN :from AND :to
				GROUP BY a.id
				ORDER BY a.held_on, a.start_time, a.id
				""")
			.param("from", from)
			.param("to", to)
			.query((rs, n) -> new OpenPrep(rs.getLong("id"), rs.getObject("held_on", LocalDate.class),
					rs.getString("title"), rs.getInt("open_count")))
			.list();
	}

	/** 追加する。活動が無ければ、外部キーで DB が断る（DataIntegrityViolationException） */
	public void insert(long activityId, String content) {
		jdbc.sql("INSERT INTO prep_tasks (activity_id, content) VALUES (:activityId, :content)")
			.param("activityId", activityId)
			.param("content", content)
			.update();
	}

	public Optional<Long> updateContent(long id, int version, String content) {
		return jdbc.sql("UPDATE prep_tasks SET content = :content, version = version + 1"
				+ " WHERE id = :id AND version = :version RETURNING activity_id")
			.param("content", content)
			.param("id", id)
			.param("version", version)
			.query(Long.class)
			.optional();
	}

	public Optional<Long> updateDone(long id, int version, boolean done) {
		return jdbc.sql("UPDATE prep_tasks SET done = :done, version = version + 1"
				+ " WHERE id = :id AND version = :version RETURNING activity_id")
			.param("done", done)
			.param("id", id)
			.param("version", version)
			.query(Long.class)
			.optional();
	}

	public Optional<Long> delete(long id, int version) {
		return jdbc.sql("DELETE FROM prep_tasks WHERE id = :id AND version = :version RETURNING activity_id")
			.param("id", id)
			.param("version", version)
			.query(Long.class)
			.optional();
	}

	public boolean activityExists(long activityId) {
		return jdbc.sql("SELECT count(*) FROM activities WHERE id = :id").param("id", activityId).query(Long.class).single() > 0;
	}

	public boolean exists(long id) {
		return jdbc.sql("SELECT count(*) FROM prep_tasks WHERE id = :id").param("id", id).query(Long.class).single() > 0;
	}

	private static PrepTask map(ResultSet rs, int rowNum) throws SQLException {
		return new PrepTask(rs.getLong("id"), rs.getLong("activity_id"), rs.getString("content"), rs.getBoolean("done"),
				rs.getInt("version"));
	}

}
