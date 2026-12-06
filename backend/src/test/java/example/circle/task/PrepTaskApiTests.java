package example.circle.task;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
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
 * 準備タスクの API のテスト（要件定義書 2.5・4.3・5.2、決定事項 D-27〜D-30、#54）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class PrepTaskApiTests {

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

	// ---- 追加・一覧（T-1・D-29） ----

	@Test
	void 追加すると作った順に並び_前後の空白は除かれ_未完了で始まる() {
		long a = activityId(today.plusDays(3));
		JsonNode r1 = body(addTask(a, "  会場の鍵を借りる  "), 201);
		assertThat(r1.size()).isEqualTo(1);
		assertThat(r1.get(0).get("content").asString()).isEqualTo("会場の鍵を借りる");
		assertThat(r1.get(0).get("done").asBoolean()).isFalse();
		assertThat(r1.get(0).get("version").asInt()).isZero();

		body(addTask(a, "資料を印刷する"), 201);
		JsonNode list = body(mvc.get().uri("/api/activities/" + a + "/tasks").exchange(), 200);
		assertThat(list.get(0).get("content").asString()).isEqualTo("会場の鍵を借りる");
		assertThat(list.get(1).get("content").asString()).isEqualTo("資料を印刷する");
	}

	@Test
	void 内容が空_全角の空白だけ_101文字は断る() {
		long a = activityId(today.plusDays(3));
		assertThat(addTask(a, "")).hasStatus(400);
		assertThat(addTask(a, "　　")).hasStatus(400);
		MvcTestResult tooLong = addTask(a, "あ".repeat(101));
		assertThat(tooLong).hasStatus(400);
		assertThat(body(tooLong).get("fieldErrors").get("content").asString()).isEqualTo("準備の内容は 100 文字までです");
		assertThat(addTask(a, "あ".repeat(100))).hasStatus(201);
		assertThat(count("SELECT count(*) FROM prep_tasks")).isEqualTo(1);
	}

	@Test
	void 無い活動への追加と一覧は_見つからないと返す() {
		assertThat(addTask(999_999, "架空の準備")).hasStatus(404);
		assertThat(mvc.get().uri("/api/activities/999999/tasks").exchange()).hasStatus(404);
		assertThat(count("SELECT count(*) FROM prep_tasks")).isZero();
	}

	@Test
	void 活動にタスクが無い時は_空の一覧を返す() {
		long a = activityId(today.plusDays(3));
		assertThat(body(mvc.get().uri("/api/activities/" + a + "/tasks").exchange(), 200).size()).isZero();
	}

	// ---- 直す・完了・削除（T-1・T-2・D-30） ----

	@Test
	void 内容を直すと版が上がり_完了にすると版が上がる() {
		long a = activityId(today.plusDays(3));
		JsonNode t = body(addTask(a, "架空の準備"), 201).get(0);
		long id = t.get("id").asLong();

		JsonNode edited = body(put("/api/tasks/" + id, Map.of("content", "直した準備", "version", 0)), 200);
		assertThat(edited.get(0).get("content").asString()).isEqualTo("直した準備");
		assertThat(edited.get(0).get("version").asInt()).isEqualTo(1);

		JsonNode done = body(put("/api/tasks/" + id + "/done", Map.of("done", true, "version", 1)), 200);
		assertThat(done.get(0).get("done").asBoolean()).isTrue();
		assertThat(done.get(0).get("version").asInt()).isEqualTo(2);

		JsonNode back = body(put("/api/tasks/" + id + "/done", Map.of("done", false, "version", 2)), 200);
		assertThat(back.get(0).get("done").asBoolean()).isFalse();
	}

	@Test
	void 古い画面から直す_完了にする_消すと断る_他の画面の変更は消えない() {
		long a = activityId(today.plusDays(3));
		long id = body(addTask(a, "架空の準備"), 201).get(0).get("id").asLong();
		body(put("/api/tasks/" + id, Map.of("content", "他の画面で直した", "version", 0)), 200); // 版 1 になる

		MvcTestResult edit = put("/api/tasks/" + id, Map.of("content", "古い画面の直し", "version", 0));
		assertThat(edit).hasStatus(409);
		assertThat(body(edit).get("code").asString()).isEqualTo("STALE");
		assertThat(put("/api/tasks/" + id + "/done", Map.of("done", true, "version", 0))).hasStatus(409);
		assertThat(mvc.delete().uri("/api/tasks/" + id + "?version=0").exchange()).hasStatus(409);

		JsonNode now = body(mvc.get().uri("/api/activities/" + a + "/tasks").exchange(), 200);
		assertThat(now.size()).isEqualTo(1);
		assertThat(now.get(0).get("content").asString()).isEqualTo("他の画面で直した");
		assertThat(now.get(0).get("done").asBoolean()).isFalse();
	}

	@Test
	void 二つの画面が同時に同じ版で完了にしても_片方だけ通り_もう片方は断られる() throws Exception {
		long a = activityId(today.plusDays(3));
		long id = body(addTask(a, "架空の準備"), 201).get(0).get("id").asLong();
		ExecutorService pool = Executors.newFixedThreadPool(2);
		try {
			CountDownLatch go = new CountDownLatch(1);
			Callable<Integer> toggle = () -> {
				go.await();
				return put("/api/tasks/" + id + "/done", Map.of("done", true, "version", 0)).getResponse().getStatus();
			};
			Future<Integer> one = pool.submit(toggle);
			Future<Integer> two = pool.submit(toggle);
			go.countDown();
			assertThat(List.of(one.get(10, TimeUnit.SECONDS), two.get(10, TimeUnit.SECONDS)))
				.containsExactlyInAnyOrder(200, 409);
		}
		finally {
			pool.shutdownNow();
		}
	}

	@Test
	void 消すと残りのタスクを返し_2つの画面で消した後の方は見つからないと返す() {
		long a = activityId(today.plusDays(3));
		body(addTask(a, "1 つ目"), 201);
		JsonNode two = body(addTask(a, "2 つ目"), 201);
		long first = two.get(0).get("id").asLong();

		JsonNode rest = body(mvc.delete().uri("/api/tasks/" + first + "?version=0").exchange(), 200);
		assertThat(rest.size()).isEqualTo(1);
		assertThat(rest.get(0).get("content").asString()).isEqualTo("2 つ目");

		MvcTestResult again = mvc.delete().uri("/api/tasks/" + first + "?version=0").exchange();
		assertThat(again).hasStatus(404);
		assertThat(put("/api/tasks/" + first + "/done", Map.of("done", true, "version", 0))).hasStatus(404);
	}

	@Test
	void 直すときも_内容の決まりを守る() {
		long a = activityId(today.plusDays(3));
		long id = body(addTask(a, "架空の準備"), 201).get(0).get("id").asLong();
		assertThat(put("/api/tasks/" + id, Map.of("content", "", "version", 0))).hasStatus(400);
		assertThat(put("/api/tasks/" + id, Map.of("content", "あ".repeat(101), "version", 0))).hasStatus(400);
		assertThat(put("/api/tasks/" + id, Map.of("content", "版が無い"))).hasStatus(400);
		assertThat(put("/api/tasks/" + id + "/done", Map.of("version", 0))).hasStatus(400);
		assertThat(mvc.delete().uri("/api/tasks/" + id).exchange()).hasStatus(400);
	}

	// ---- 中止・過ぎた活動・活動の削除（D-28・4.3） ----

	@Test
	void 中止の活動と過ぎた活動のタスクも_足せて直せる() {
		long cancelled = activityId(today.plusDays(3));
		assertThat(put("/api/activities/" + cancelled + "/cancelled", Map.of("cancelled", true, "version", 0)))
			.hasStatus(200);
		JsonNode c = body(addTask(cancelled, "中止の活動の準備"), 201);
		assertThat(put("/api/tasks/" + c.get(0).get("id").asLong() + "/done", Map.of("done", true, "version", 0)))
			.hasStatus(200);

		long past = activityId(today.minusDays(3));
		JsonNode p = body(addTask(past, "過ぎた活動の準備"), 201);
		assertThat(put("/api/tasks/" + p.get(0).get("id").asLong() + "/done", Map.of("done", true, "version", 0)))
			.hasStatus(200);
	}

	@Test
	void 活動を消すと_準備タスクも一緒に消え_ほかの活動のタスクは残る() {
		long a = activityId(today.plusDays(3));
		long other = activityId(today.plusDays(10));
		body(addTask(a, "消える準備"), 201);
		body(addTask(other, "残る準備"), 201);

		assertThat(mvc.delete().uri("/api/activities/" + a + "?version=0").exchange()).hasStatus(204);
		assertThat(count("SELECT count(*) FROM prep_tasks WHERE activity_id = " + a)).isZero();
		assertThat(count("SELECT count(*) FROM prep_tasks WHERE activity_id = " + other)).isEqualTo(1);
	}

	// ---- 活動の一覧に出す数（T-3・D-27） ----

	@Test
	void 活動の返事に_タスクの数と未完了の数が付く() {
		long a = activityId(today.plusDays(3));
		body(addTask(a, "1"), 201);
		body(addTask(a, "2"), 201);
		JsonNode three = body(addTask(a, "3"), 201);
		put("/api/tasks/" + three.get(0).get("id").asLong() + "/done", Map.of("done", true, "version", 0));

		JsonNode detail = body(mvc.get().uri("/api/activities/" + a).exchange(), 200);
		assertThat(detail.get("activity").get("taskCount").asInt()).isEqualTo(3);
		assertThat(detail.get("activity").get("openTaskCount").asInt()).isEqualTo(2);

		long empty = activityId(today.plusDays(10));
		JsonNode none = body(mvc.get().uri("/api/activities/" + empty).exchange(), 200);
		assertThat(none.get("activity").get("taskCount").asInt()).isZero();
		assertThat(none.get("activity").get("openTaskCount").asInt()).isZero();
	}

	// ---- 補助 ----

	private long activityId(LocalDate heldOn) {
		Map<String, Object> b = Map.of("heldOn", heldOn.toString(), "startTime", "19:00", "endTime", "21:00",
				"category", "READING", "title", "架空の読書会", "content", "");
		MvcTestResult r = post("/api/activities", b);
		assertThat(r).hasStatus(201);
		return body(r).get("activity").get("id").asLong();
	}

	private MvcTestResult addTask(long activityId, String content) {
		return post("/api/activities/" + activityId + "/tasks", Map.of("content", content));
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

	/** 状態の番号を確かめてから、返事の中身を読む */
	private JsonNode body(MvcTestResult r, int status) {
		assertThat(r).hasStatus(status);
		return body(r);
	}

}
