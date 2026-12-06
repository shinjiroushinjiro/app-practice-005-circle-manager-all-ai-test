package example.circle.note;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

import example.circle.TestcontainersConfiguration;
import example.circle.common.TimeConfig;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * メモを探す API のテスト（N-3、決定事項 D-36〜D-38、#60）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class NoteSearchApiTests {

	@Autowired
	MockMvcTester mvc;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	JsonMapper json;

	LocalDate today;

	@BeforeEach
	void clean() {
		jdbc.sql("DELETE FROM fee_payments").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
		today = LocalDate.now(TimeConfig.ZONE);
	}

	@Test
	void 言葉と種類が空なら_書いてあるメモを新しい順に出し_メモの無い活動は出ない() {
		long old = withNote(today.minusDays(10), "READING", "古い会", "内容A", "");
		long recent = withNote(today.minusDays(2), "ENGLISH", "新しい会", "内容B", "");
		activity(today.minusDays(1), "READING", "メモの無い会");
		assertThat(ids(search(""))).containsExactly(recent, old);
	}

	@Test
	void 言葉は全部を含むものだけ_空白は全角も区切り_大文字小文字は区別しない() {
		long a = withNote(today, "READING", "会A", "Spring Boot の話をした", "");
		withNote(today.minusDays(1), "READING", "会B", "Spring だけ", "");
		assertThat(ids(search("spring boot"))).containsExactly(a);
		assertThat(ids(search("spring　BOOT"))).containsExactly(a); // 全角の空白
		assertThat(ids(search("spring"))).hasSize(2);
	}

	@Test
	void 題名と4つの欄のどれに当たっても出て_一致した欄と前後の文が返る() {
		long t = withNote(today, "READING", "架空の特別会", "関係ない", "");
		long h = withNote(today.minusDays(1), "READING", "会B", "", "次回は資料を先に配る");
		JsonNode byTitle = search("特別会").get("hits").get(0);
		assertThat(byTitle.get("activityId").asLong()).isEqualTo(t);
		assertThat(byTitle.get("field").asString()).isEqualTo("title");
		JsonNode byHandover = search("資料").get("hits").get(0);
		assertThat(byHandover.get("activityId").asLong()).isEqualTo(h);
		assertThat(byHandover.get("field").asString()).isEqualTo("handover");
		assertThat(byHandover.get("snippet").asString()).contains("資料");
	}

	@Test
	void 種類で絞れ_言葉と組み合わせられる() {
		long r = withNote(today, "READING", "読書会", "質問を集める", "");
		withNote(today.minusDays(1), "ENGLISH", "英会話", "質問を集める", "");
		assertThat(ids(search(null, "READING"))).containsExactly(r);
		assertThat(ids(search("質問", "READING"))).containsExactly(r);
		assertThat(ids(search("質問"))).hasSize(2);
		assertThat(get(null, "NOPE")).hasStatus(400);
	}

	@Test
	void パーセントとアンダースコアは普通の文字として探す_SQLの文字は効かない() {
		long p = withNote(today, "READING", "会A", "達成率は 100% だった", "");
		withNote(today.minusDays(1), "READING", "会B", "100 点だった", "");
		assertThat(ids(search("100%"))).containsExactly(p);
		assertThat(ids(search("%"))).containsExactly(p);
		assertThat(ids(search("a_b"))).isEmpty();
		assertThat(ids(search("_"))).isEmpty(); // 「_」は「何か 1 文字」ではなく、ただの「_」
		assertThat(ids(search("'; DROP TABLE activities;--"))).isEmpty();
		assertThat(count("SELECT count(*) FROM activities")).isEqualTo(2);
	}

	@Test
	void 言葉は5個まで_全体で100文字まで() {
		assertThat(get("a b c d e", null)).hasStatus(200);
		MvcTestResult six = get("a b c d e f", null);
		assertThat(six).hasStatus(400);
		assertThat(json.readTree(six.getResponse().getContentAsByteArray()).get("fieldErrors").get("q").asString())
			.isEqualTo("言葉は 5 個までです");
		assertThat(get("あ".repeat(101), null)).hasStatus(400);
		assertThat(get("あ".repeat(100), null)).hasStatus(200);
	}

	@Test
	void 件数が上限を超えたら_上限で切り_truncatedを立てる() {
		for (int i = 0; i < 51; i++) {
			withNote(today.minusDays(i), "READING", "会" + i, "同じ言葉", "");
		}
		JsonNode r = search("同じ言葉");
		assertThat(r.get("hits")).hasSize(50);
		assertThat(r.get("truncated").asBoolean()).isTrue();
		assertThat(search("同じ言葉", "ENGLISH").get("truncated").asBoolean()).isFalse();
	}

	@Test
	void 小文字にすると長さが変わる文字が前にあっても_落ちずに前後の文を返す() {
		long a = withNote(today, "READING", "会A", "İ".repeat(30) + "探す言葉", "");
		JsonNode hit = search("探す言葉").get("hits").get(0);
		assertThat(hit.get("activityId").asLong()).isEqualTo(a);
		assertThat(hit.get("snippet").asString()).contains("探す言葉");
	}

	@Test
	void 改行しない空白も区切りとして数え_前後にあっても空の言葉にならない() {
		long a = withNote(today, "READING", "会A", "読書 会の話", "");
		assertThat(ids(search("読書 会の話"))).containsExactly(a);
		assertThat(ids(search(" 読書 "))).containsExactly(a);
	}

	@Test
	void 活動を消すと_探しても出ない() {
		long a = withNote(today, "READING", "消える会", "探す言葉", "");
		assertThat(ids(search("探す言葉"))).containsExactly(a);
		assertThat(mvc.delete().uri("/api/activities/" + a + "?version=0").exchange()).hasStatus(204);
		assertThat(ids(search("探す言葉"))).isEmpty();
	}

	// ---- 補助 ----

	/** 言葉は、そのままの文字で渡す（URL の書き方への変換は、テストの道具がする） */
	private JsonNode search(String q) {
		return search(q, null);
	}

	private JsonNode search(String q, String category) {
		MvcTestResult r = get(q, category);
		assertThat(r).hasStatus(200);
		return json.readTree(r.getResponse().getContentAsByteArray());
	}

	private MvcTestResult get(String q, String category) {
		var req = mvc.get().uri("/api/notes/search");
		if (q != null) {
			req = req.queryParam("q", q);
		}
		if (category != null) {
			req = req.queryParam("category", category);
		}
		return req.exchange();
	}

	private static List<Long> ids(JsonNode result) {
		List<Long> out = new ArrayList<>();
		result.get("hits").forEach(h -> out.add(h.get("activityId").asLong()));
		return out;
	}

	private long withNote(LocalDate heldOn, String category, String title, String content, String handover) {
		long id = activity(heldOn, category, title);
		Map<String, Object> m = new HashMap<>();
		m.put("content", content);
		m.put("goodPoints", "");
		m.put("improvements", "");
		m.put("handover", handover);
		m.put("version", null);
		MvcTestResult r = mvc.put()
			.uri("/api/activities/" + id + "/note")
			.contentType(MediaType.APPLICATION_JSON)
			.content(json.writeValueAsString(m))
			.exchange();
		assertThat(r).hasStatus(200);
		return id;
	}

	private long activity(LocalDate heldOn, String category, String title) {
		Map<String, Object> b = Map.of("heldOn", heldOn.toString(), "startTime", "19:00", "endTime", "21:00",
				"category", category, "title", title, "content", "");
		MvcTestResult r = mvc.post()
			.uri("/api/activities")
			.contentType(MediaType.APPLICATION_JSON)
			.content(json.writeValueAsString(b))
			.exchange();
		assertThat(r).hasStatus(201);
		return json.readTree(r.getResponse().getContentAsByteArray()).get("activity").get("id").asLong();
	}

	private long count(String sql) {
		return jdbc.sql(sql).query(Long.class).single();
	}

}
