package example.circle.note;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import example.circle.activity.ActivityCategory;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * 活動メモの表を読み書きする。SQL の値は必ず「:名前」で渡す（文字をつなげて SQL を作らない）。
 */
@Repository
public class ActivityNoteRepository {

	private static final String COLUMNS = "activity_id, content, good_points, improvements, handover, version";

	private final JdbcClient jdbc;

	public ActivityNoteRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public Optional<ActivityNote> find(long activityId) {
		return jdbc.sql("SELECT " + COLUMNS + " FROM activity_notes WHERE activity_id = :id")
			.param("id", activityId)
			.query(ActivityNoteRepository::map)
			.optional();
	}

	public boolean activityExists(long activityId) {
		return jdbc.sql("SELECT count(*) FROM activities WHERE id = :id").param("id", activityId).query(Long.class).single() > 0;
	}

	/**
	 * 新しく書く。もう書かれていたら（他の画面が先に書いた）何もせず、空を返す。
	 * 活動が無ければ、外部キーで DB が断る（DataIntegrityViolationException）。
	 */
	public Optional<ActivityNote> insert(long activityId, ActivityNoteRequests.Save s) {
		return jdbc.sql("INSERT INTO activity_notes (activity_id, content, good_points, improvements, handover)"
				+ " VALUES (:id, :content, :good, :improvements, :handover)"
				+ " ON CONFLICT (activity_id) DO NOTHING RETURNING " + COLUMNS)
			.param("id", activityId)
			.param("content", s.content())
			.param("good", s.goodPoints())
			.param("improvements", s.improvements())
			.param("handover", s.handover())
			.query(ActivityNoteRepository::map)
			.optional();
	}

	/** 版の番号が合うときだけ直す。直せなければ空 */
	public Optional<ActivityNote> update(long activityId, int version, ActivityNoteRequests.Save s) {
		return jdbc.sql("UPDATE activity_notes SET content = :content, good_points = :good, improvements = :improvements,"
				+ " handover = :handover, version = version + 1"
				+ " WHERE activity_id = :id AND version = :version RETURNING " + COLUMNS)
			.param("id", activityId)
			.param("version", version)
			.param("content", s.content())
			.param("good", s.goodPoints())
			.param("improvements", s.improvements())
			.param("handover", s.handover())
			.query(ActivityNoteRepository::map)
			.optional();
	}

	/** 版の番号が合うときだけ消す。消した数を返す */
	public int delete(long activityId, int version) {
		return jdbc.sql("DELETE FROM activity_notes WHERE activity_id = :id AND version = :version")
			.param("id", activityId)
			.param("version", version)
			.update();
	}

	/**
	 * 前回の申し送り（D-34）。その活動より前の、同じ種類で、中止でない活動のうち、申し送りが空でない一番新しいメモ。
	 * 活動が無ければ空。
	 */
	public Optional<ActivityNote.Previous> findPrevious(long activityId) {
		return jdbc.sql("""
				SELECT a.id, a.held_on, a.title, n.handover
				FROM activities a
				JOIN activity_notes n ON n.activity_id = a.id
				JOIN activities me ON me.id = :id
				WHERE a.category = me.category
				  AND (a.held_on, a.start_time, a.id) < (me.held_on, me.start_time, me.id)
				  AND NOT a.cancelled
				  AND length(btrim(n.handover)) > 0
				ORDER BY a.held_on DESC, a.start_time DESC, a.id DESC
				LIMIT 1
				""")
			.param("id", activityId)
			.query((rs, n) -> new ActivityNote.Previous(rs.getLong("id"), rs.getObject("held_on", LocalDate.class),
					rs.getString("title"), rs.getString("handover")))
			.optional();
	}

	/** 探した 1 行分（メモの 4 つの欄と、活動の日付・題名・種類） */
	public record Row(long activityId, LocalDate heldOn, String title, ActivityCategory category, String content,
			String goodPoints, String improvements, String handover) {
	}

	/**
	 * メモを探す（D-36）。words は全部を含むもの（4 つの欄か題名のどれかに）。category が null なら種類は問わない。
	 * 新しい順に limit 件。LIKE の % _ \ は普通の文字として扱い、言葉は必ず「:名前」で渡す。
	 */
	public List<Row> search(List<String> words, ActivityCategory category, int limit) {
		StringBuilder sql = new StringBuilder("""
				SELECT a.id, a.held_on, a.title, a.category, n.content, n.good_points, n.improvements, n.handover
				FROM activity_notes n JOIN activities a ON a.id = n.activity_id
				WHERE TRUE
				""");
		for (int i = 0; i < words.size(); i++) {
			sql.append(" AND (a.title ILIKE :w").append(i).append(" ESCAPE '\\'")
				.append(" OR n.content ILIKE :w").append(i).append(" ESCAPE '\\'")
				.append(" OR n.good_points ILIKE :w").append(i).append(" ESCAPE '\\'")
				.append(" OR n.improvements ILIKE :w").append(i).append(" ESCAPE '\\'")
				.append(" OR n.handover ILIKE :w").append(i).append(" ESCAPE '\\')");
		}
		if (category != null) {
			sql.append(" AND a.category = :category");
		}
		sql.append(" ORDER BY a.held_on DESC, a.start_time DESC, a.id DESC LIMIT :limit");
		JdbcClient.StatementSpec spec = jdbc.sql(sql.toString());
		for (int i = 0; i < words.size(); i++) {
			spec = spec.param("w" + i, "%" + words.get(i).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
		}
		if (category != null) {
			spec = spec.param("category", category.name());
		}
		return spec.param("limit", limit)
			.query((rs, n) -> new Row(rs.getLong("id"), rs.getObject("held_on", LocalDate.class), rs.getString("title"),
					ActivityCategory.valueOf(rs.getString("category")), rs.getString("content"),
					rs.getString("good_points"), rs.getString("improvements"), rs.getString("handover")))
			.list();
	}

	private static ActivityNote map(ResultSet rs, int rowNum) throws SQLException {
		return new ActivityNote(rs.getLong("activity_id"), rs.getString("content"), rs.getString("good_points"),
				rs.getString("improvements"), rs.getString("handover"), rs.getInt("version"));
	}

}
