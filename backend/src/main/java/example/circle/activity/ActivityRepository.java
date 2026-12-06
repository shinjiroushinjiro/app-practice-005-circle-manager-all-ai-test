package example.circle.activity;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * 活動の表を読み書きする。人数（A-4）は出欠の表から数えて一緒に返す。
 * SQL の値は必ず「:名前」で渡す（文字をつなげて SQL を作らない）。
 */
@Repository
public class ActivityRepository {

	/** 活動と人数。WHERE と ORDER は呼ぶ側で足す */
	private static final String SELECT = """
			SELECT a.id, a.held_on, a.start_time, a.end_time, a.category, a.title, a.content, a.cancelled, a.version,
			       count(t.id) AS target_count,
			       count(t.id) FILTER (WHERE t.absent) AS absent_count,
			       (SELECT count(*) FROM prep_tasks p WHERE p.activity_id = a.id) AS task_count,
			       (SELECT count(*) FROM prep_tasks p WHERE p.activity_id = a.id AND NOT p.done) AS open_task_count
			FROM activities a
			LEFT JOIN attendances t ON t.activity_id = a.id
			""";

	private static final String GROUP_ORDER = " GROUP BY a.id ORDER BY a.held_on, a.start_time, a.id";

	private final JdbcClient jdbc;

	public ActivityRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** from 〜 to（両方を含む）の活動 */
	public List<Activity> findBetween(LocalDate from, LocalDate to) {
		return jdbc.sql(SELECT + " WHERE a.held_on BETWEEN :from AND :to" + GROUP_ORDER)
			.param("from", from)
			.param("to", to)
			.query(ActivityRepository::map)
			.list();
	}

	/** 今日以降で、中止でない一番早い活動（H-1） */
	public Optional<Activity> findNext(LocalDate today) {
		return jdbc.sql(SELECT + " WHERE a.held_on >= :today AND NOT a.cancelled" + GROUP_ORDER + " LIMIT 1")
			.param("today", today)
			.query(ActivityRepository::map)
			.optional();
	}

	/** 中止かどうかを読み、トランザクションが終わるまで、その行の中止の付け外しを待たせる。無ければ空 */
	public Optional<Boolean> lockAndReadCancelled(long id) {
		return jdbc.sql("SELECT cancelled FROM activities WHERE id = :id FOR SHARE")
			.param("id", id)
			.query(Boolean.class)
			.optional();
	}

	public Optional<Activity> findById(long id) {
		return jdbc.sql(SELECT + " WHERE a.id = :id" + GROUP_ORDER)
			.param("id", id)
			.query(ActivityRepository::map)
			.optional();
	}

	/** 追加して、新しい id を返す */
	public long insert(LocalDate heldOn, LocalTime start, LocalTime end, ActivityCategory category, String title,
			String content) {
		return jdbc.sql("""
				INSERT INTO activities (held_on, start_time, end_time, category, title, content)
				VALUES (:heldOn, :start, :end, :category, :title, :content) RETURNING id
				""")
			.param("heldOn", heldOn)
			.param("start", start)
			.param("end", end)
			.param("category", category.name())
			.param("title", title)
			.param("content", content)
			.query(Long.class)
			.single();
	}

	/** 版の番号が合うときだけ直す。直した数（0 か 1）を返す */
	public int update(long id, int version, LocalDate heldOn, LocalTime start, LocalTime end, ActivityCategory category,
			String title, String content) {
		return jdbc.sql("""
				UPDATE activities SET held_on = :heldOn, start_time = :start, end_time = :end, category = :category,
				       title = :title, content = :content, version = version + 1
				WHERE id = :id AND version = :version
				""")
			.param("heldOn", heldOn)
			.param("start", start)
			.param("end", end)
			.param("category", category.name())
			.param("title", title)
			.param("content", content)
			.param("id", id)
			.param("version", version)
			.update();
	}

	/** 版の番号が合うときだけ、中止の印を付け外しする */
	public int updateCancelled(long id, int version, boolean cancelled) {
		return jdbc.sql("UPDATE activities SET cancelled = :cancelled, version = version + 1"
				+ " WHERE id = :id AND version = :version")
			.param("cancelled", cancelled)
			.param("id", id)
			.param("version", version)
			.update();
	}

	/** 版の番号が合うときだけ消す（出欠・準備タスクも一緒に消える）。消した数を返す */
	public int delete(long id, int version) {
		return jdbc.sql("DELETE FROM activities WHERE id = :id AND version = :version")
			.param("id", id)
			.param("version", version)
			.update();
	}

	private static Activity map(ResultSet rs, int rowNum) throws SQLException {
		int target = rs.getInt("target_count");
		int absent = rs.getInt("absent_count");
		return new Activity(rs.getLong("id"), rs.getObject("held_on", LocalDate.class),
				rs.getObject("start_time", LocalTime.class), rs.getObject("end_time", LocalTime.class),
				ActivityCategory.valueOf(rs.getString("category")), rs.getString("title"), rs.getString("content"),
				rs.getBoolean("cancelled"), rs.getInt("version"), target, absent, target - absent,
				rs.getInt("task_count"), rs.getInt("open_task_count"));
	}

}
