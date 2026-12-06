package example.circle.note;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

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
 * 活動メモの API のテスト（要件定義書 2.6・4.3・5.2、決定事項 D-32〜D-35、#58）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class ActivityNoteApiTests {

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

	// ---- 書く・読む（N-1・D-32） ----

	@Test
	void 書いていない活動は_メモも前回も空で返る() {
		long a = activity(today.plusDays(3), "READING");
		JsonNode v = body(mvc.get().uri(uri(a)).exchange(), 200);
		assertThat(v.get("note").isNull()).isTrue();
		assertThat(v.get("previous").isNull()).isTrue();
	}

	@Test
	void 新しく書くと版0で保存され_読み直しても同じ_前後の空白は除かれる() {
		long a = activity(today.plusDays(3), "READING");
		JsonNode saved = body(put(uri(a), note("  当日の内容  ", "良かった点", "", "次回は資料を先に配る", null)), 200);
		assertThat(saved.get("note").get("content").asString()).isEqualTo("当日の内容");
		assertThat(saved.get("note").get("improvements").asString()).isEmpty();
		assertThat(saved.get("note").get("version").asInt()).isZero();

		JsonNode again = body(mvc.get().uri(uri(a)).exchange(), 200);
		assertThat(again.get("note").get("handover").asString()).isEqualTo("次回は資料を先に配る");
	}

	@Test
	void 全部空_空白だけは断り_どれか1つ書けば保存でき_2001文字は断る() {
		long a = activity(today.plusDays(3), "READING");
		assertThat(put(uri(a), note("", "", "", "", null))).hasStatus(400);
		assertThat(put(uri(a), note("　 ", " ", "", "　", null))).hasStatus(400);
		assertThat(count("SELECT count(*) FROM activity_notes")).isZero();

		MvcTestResult tooLong = put(uri(a), note("", "", "あ".repeat(2001), "", null));
		assertThat(tooLong).hasStatus(400);
		assertThat(body(tooLong).get("fieldErrors").get("improvements").asString()).isEqualTo("改善点は 2,000 文字までです");
		assertThat(put(uri(a), note("", "", "あ".repeat(2000), "", null))).hasStatus(200);
	}

	@Test
	void 無い活動は見つからないと返す() {
		assertThat(mvc.get().uri("/api/activities/999999/note").exchange()).hasStatus(404);
		assertThat(put("/api/activities/999999/note", note("内容", "", "", "", null))).hasStatus(404);
		assertThat(count("SELECT count(*) FROM activity_notes")).isZero();
	}

	@Test
	void 中止の活動と過ぎた活動にも書ける_D33() {
		long cancelled = activity(today.plusDays(3), "READING");
		assertThat(put("/api/activities/" + cancelled + "/cancelled", Map.of("cancelled", true, "version", 0)))
			.hasStatus(200);
		assertThat(put(uri(cancelled), note("中止の理由", "", "", "", null))).hasStatus(200);
		long past = activity(today.minusDays(3), "READING");
		assertThat(put(uri(past), note("当日の内容", "", "", "", null))).hasStatus(200);
	}

	// ---- 2 つの画面（D-35） ----

	@Test
	void 直すと版が上がり_古い版で直す_消すと断られ_他の画面の内容は消えない() {
		long a = activity(today.plusDays(3), "READING");
		body(put(uri(a), note("最初", "", "", "", null)), 200);
		JsonNode edited = body(put(uri(a), note("他の画面で直した", "", "", "", 0)), 200);
		assertThat(edited.get("note").get("version").asInt()).isEqualTo(1);

		MvcTestResult stale = put(uri(a), note("古い画面の直し", "", "", "", 0));
		assertThat(stale).hasStatus(409);
		assertThat(body(stale).get("code").asString()).isEqualTo("STALE");
		assertThat(mvc.delete().uri(uri(a) + "?version=0").exchange()).hasStatus(409);
		assertThat(body(mvc.get().uri(uri(a)).exchange(), 200).get("note").get("content").asString())
			.isEqualTo("他の画面で直した");
	}

	@Test
	void 新しく書く時にもう書かれていたら断る() {
		long a = activity(today.plusDays(3), "READING");
		body(put(uri(a), note("先に書かれた", "", "", "", null)), 200);
		MvcTestResult second = put(uri(a), note("後から新しく書く", "", "", "", null));
		assertThat(second).hasStatus(409);
		assertThat(body(second).get("code").asString()).isEqualTo("STALE");
		assertThat(body(mvc.get().uri(uri(a)).exchange(), 200).get("note").get("content").asString())
			.isEqualTo("先に書かれた");
	}

	@Test
	void 二つの画面が同時に新しく書いても_片方だけ通り_もう片方は断られる() throws Exception {
		long a = activity(today.plusDays(3), "READING");
		ExecutorService pool = Executors.newFixedThreadPool(2);
		try {
			CountDownLatch go = new CountDownLatch(1);
			Callable<Integer> write = () -> {
				go.await();
				return put(uri(a), note("同時に書いた", "", "", "", null)).getResponse().getStatus();
			};
			Future<Integer> one = pool.submit(write);
			Future<Integer> two = pool.submit(write);
			go.countDown();
			assertThat(List.of(one.get(10, TimeUnit.SECONDS), two.get(10, TimeUnit.SECONDS)))
				.containsExactlyInAnyOrder(200, 409);
		}
		finally {
			pool.shutdownNow();
		}
		assertThat(count("SELECT count(*) FROM activity_notes")).isEqualTo(1);
	}

	@Test
	void 消すと本当に消え_2つの画面で消した後の方と_消された後に直すのは見つからないと返す() {
		long a = activity(today.plusDays(3), "READING");
		body(put(uri(a), note("消すメモ", "", "", "", null)), 200);
		assertThat(mvc.delete().uri(uri(a) + "?version=0").exchange()).hasStatus(204);
		assertThat(count("SELECT count(*) FROM activity_notes")).isZero();
		assertThat(mvc.delete().uri(uri(a) + "?version=0").exchange()).hasStatus(404);
		assertThat(put(uri(a), note("消された後に直す", "", "", "", 0))).hasStatus(404);
		assertThat(mvc.delete().uri(uri(a)).exchange()).hasStatus(400);
	}

	@Test
	void 活動を消すと_メモも一緒に消える() {
		long a = activity(today.plusDays(3), "READING");
		long other = activity(today.plusDays(10), "READING");
		body(put(uri(a), note("消えるメモ", "", "", "", null)), 200);
		body(put(uri(other), note("残るメモ", "", "", "", null)), 200);
		assertThat(mvc.delete().uri("/api/activities/" + a + "?version=0").exchange()).hasStatus(204);
		assertThat(count("SELECT count(*) FROM activity_notes WHERE activity_id = " + a)).isZero();
		assertThat(count("SELECT count(*) FROM activity_notes WHERE activity_id = " + other)).isEqualTo(1);
	}

	// ---- 前回の申し送り（N-2・D-34） ----

	@Test
	void 前回の申し送りは_同じ種類で中止でなく申し送りが空でない一番新しいメモ() {
		long a = activity(today.minusDays(14), "READING");
		long b = activity(today.minusDays(7), "READING");
		long c = activity(today.minusDays(5), "ENGLISH");
		long d = activity(today.minusDays(4), "READING");
		long target = activity(today.plusDays(3), "READING");
		body(put(uri(a), note("", "", "", "A の申し送り", null)), 200);
		body(put(uri(b), note("申し送りは空のメモ", "", "", "", null)), 200); // 申し送りが空 → 飛ばす
		body(put(uri(c), note("", "", "", "英会話の申し送り", null)), 200); // 種類が違う → 飛ばす
		body(put(uri(d), note("", "", "", "中止の活動の申し送り", null)), 200);
		assertThat(put("/api/activities/" + d + "/cancelled", Map.of("cancelled", true, "version", 0))).hasStatus(200);

		JsonNode prev = body(mvc.get().uri(uri(target)).exchange(), 200).get("previous");
		assertThat(prev.get("activityId").asLong()).isEqualTo(a);
		assertThat(prev.get("handover").asString()).isEqualTo("A の申し送り");
		assertThat(prev.get("title").asString()).isEqualTo("架空の読書会");
		assertThat(prev.get("heldOn").asString()).isEqualTo(today.minusDays(14).toString());

		// B に申し送りを書くと、B が前回になる
		body(put(uri(b), note("", "", "", "B の申し送り", 0)), 200);
		assertThat(body(mvc.get().uri(uri(target)).exchange(), 200).get("previous").get("activityId").asLong())
			.isEqualTo(b);
	}

	@Test
	void 前回の申し送りは_自分より後の活動からは取らず_いちばん最初の活動には出ない() {
		long first = activity(today.minusDays(14), "READING");
		long later = activity(today.plusDays(10), "READING");
		body(put(uri(later), note("", "", "", "後の申し送り", null)), 200);
		assertThat(body(mvc.get().uri(uri(first)).exchange(), 200).get("previous").isNull()).isTrue();
		// 自分のメモは、自分の前回にならない
		body(put(uri(first), note("", "", "", "自分の申し送り", null)), 200);
		assertThat(body(mvc.get().uri(uri(first)).exchange(), 200).get("previous").isNull()).isTrue();
	}

	@Test
	void 同じ日の活動は_開始時刻の早い方が前になる() {
		long early = activityAt(today.plusDays(3), "READING", "10:00", "12:00");
		long late = activityAt(today.plusDays(3), "READING", "19:00", "21:00");
		body(put(uri(early), note("", "", "", "朝の申し送り", null)), 200);
		assertThat(body(mvc.get().uri(uri(late)).exchange(), 200).get("previous").get("activityId").asLong())
			.isEqualTo(early);
		assertThat(body(mvc.get().uri(uri(early)).exchange(), 200).get("previous").isNull()).isTrue();
	}

	// ---- 補助 ----

	private static String uri(long activityId) {
		return "/api/activities/" + activityId + "/note";
	}

	private static Map<String, Object> note(String content, String good, String improvements, String handover,
			Integer version) {
		Map<String, Object> m = new HashMap<>();
		m.put("content", content);
		m.put("goodPoints", good);
		m.put("improvements", improvements);
		m.put("handover", handover);
		m.put("version", version);
		return m;
	}

	private long activity(LocalDate heldOn, String category) {
		return activityAt(heldOn, category, "19:00", "21:00");
	}

	private long activityAt(LocalDate heldOn, String category, String start, String end) {
		Map<String, Object> b = Map.of("heldOn", heldOn.toString(), "startTime", start, "endTime", end, "category",
				category, "title", "架空の読書会", "content", "");
		MvcTestResult r = post("/api/activities", b);
		assertThat(r).hasStatus(201);
		return body(r).get("activity").get("id").asLong();
	}

	private long count(String sql) {
		return jdbc.sql(sql).query(Long.class).single();
	}

	private MvcTestResult post(String uri, Map<String, ?> b) {
		return mvc.post().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b)).exchange();
	}

	private MvcTestResult put(String uri, Map<String, ?> b) {
		return mvc.put().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b)).exchange();
	}

	private JsonNode body(MvcTestResult r) {
		return json.readTree(r.getResponse().getContentAsByteArray());
	}

	private JsonNode body(MvcTestResult r, int status) {
		assertThat(r).hasStatus(status);
		return body(r);
	}

}
