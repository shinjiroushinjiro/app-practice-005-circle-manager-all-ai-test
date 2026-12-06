package example.circle.notice;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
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
 * 「気をつけること」の帯の API のテスト（H-2、#41）。
 * 日本の 0 時をまたいで動くと、テストとサーバーの「今日」がずれて失敗することがある（もう一度動かす）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class NoticeApiTests {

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
		jdbc.sql("UPDATE settings SET monthly_fee = 3000, version = 0").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
		today = LocalDate.now(TimeConfig.ZONE);
	}

	@Test
	void 気をつけることが無ければ空() {
		JsonNode n = notices();
		assertThat(n.get("items").size()).isZero();
		assertThat(n.get("asOf").asString()).isEqualTo(today.toString());
	}

	@Test
	void 先月と今月の未払いの人数を_先月から出す() {
		YearMonth thisMonth = YearMonth.from(today);
		YearMonth last = thisMonth.minusMonths(1);
		long a = member("架空 一郎");
		member("架空 二郎");
		activity(last.atDay(1)); // 先月: 2 人とも未払い
		activity(thisMonth.minusMonths(2).atDay(1)); // 先々月は出さない
		assertThat(post("/api/fees/payments", Map.of("memberId", a, "targetMonth", last.toString(), "receivedOn",
				today.toString(), "feeVersion", 0))).hasStatus(201);

		JsonNode items = notices().get("items");
		assertThat(items.size()).isEqualTo(1);
		assertThat(items.get(0).get("kind").asString()).isEqualTo("UNPAID_FEES");
		assertThat(items.get(0).get("month").asString()).isEqualTo(last.toString());
		assertThat(items.get(0).get("count").asInt()).isEqualTo(1);

		// 今月の過ぎた日にも出席があれば、今月も出す（1 日なら過ぎた日が無いので確かめない）
		if (today.getDayOfMonth() > 1) {
			activity(thisMonth.atDay(1));
			JsonNode both = notices().get("items");
			assertThat(both.size()).isEqualTo(2);
			assertThat(both.get(1).get("month").asString()).isEqualTo(thisMonth.toString());
			assertThat(both.get(1).get("count").asInt()).isEqualTo(2);
		}
	}

	@Test
	void 今日の活動はまだ未払いに数えない_D6() {
		member("架空 一郎");
		activity(today);
		assertThat(notices().get("items").size()).isZero();
	}

	// ---- 近い活動の未完了の準備（T-3・D-31） ----

	@Test
	void 今日から7日後までの活動の未完了の準備を_日付の近い順に出す_境目は両方の日を含む() {
		long in7 = activityWithTasks(today.plusDays(7), "7 日後の会", 1, 0);
		long in8 = activityWithTasks(today.plusDays(8), "8 日後の会", 1, 0);
		long todayActivity = activityWithTasks(today, "今日の会", 2, 1);
		long in3 = activityWithTasks(today.plusDays(3), "3 日後の会", 3, 0);

		JsonNode items = notices().get("items");
		assertThat(items.size()).isEqualTo(3); // 8 日後は出さない
		assertThat(items.get(0).get("activityId").asLong()).isEqualTo(todayActivity);
		assertThat(items.get(0).get("kind").asString()).isEqualTo("UPCOMING_PREP");
		assertThat(items.get(0).get("count").asInt()).isEqualTo(1); // 2 つのうち 1 つは完了
		assertThat(items.get(0).get("title").asString()).isEqualTo("今日の会");
		assertThat(items.get(0).get("heldOn").asString()).isEqualTo(today.toString());
		assertThat(items.get(1).get("activityId").asLong()).isEqualTo(in3);
		assertThat(items.get(1).get("count").asInt()).isEqualTo(3);
		assertThat(items.get(2).get("activityId").asLong()).isEqualTo(in7);
		List<Long> shown = new ArrayList<>();
		items.forEach(n -> shown.add(n.get("activityId").asLong()));
		assertThat(shown).containsExactly(todayActivity, in3, in7).doesNotContain(in8);
	}

	@Test
	void 全部完了_中止_過ぎた活動_準備の無い活動は出さない() {
		activityWithTasks(today.plusDays(1), "全部完了の会", 2, 2);
		long cancelled = activityWithTasks(today.plusDays(2), "中止の会", 1, 0);
		assertThat(put("/api/activities/" + cancelled + "/cancelled", Map.of("cancelled", true, "version", 0)))
			.hasStatus(200);
		activityWithTasks(today.minusDays(1), "過ぎた会", 1, 0);
		activityWithTasks(today.plusDays(3), "準備の無い会", 0, 0);

		assertThat(notices().get("items").size()).isZero();
	}

	@Test
	void 準備の知らせは_会費の未払いより先に並び_準備の欄は会費の欄を使わない() {
		member("架空 一郎");
		activity(YearMonth.from(today).minusMonths(1).atDay(1)); // 先月に出席があり、未払い
		long prep = activityWithTasks(today.plusDays(2), "近い会", 1, 0);

		JsonNode items = notices().get("items");
		assertThat(items.get(0).get("kind").asString()).isEqualTo("UPCOMING_PREP");
		assertThat(items.get(0).get("activityId").asLong()).isEqualTo(prep);
		assertThat(items.get(0).get("month").isNull()).isTrue();
		assertThat(items.get(items.size() - 1).get("kind").asString()).isEqualTo("UNPAID_FEES");
		assertThat(items.get(items.size() - 1).get("activityId").isNull()).isTrue();
	}

	/** 活動を作り、準備を total 個足して、そのうち done 個を完了にする。活動の id を返す */
	private long activityWithTasks(LocalDate heldOn, String title, int total, int done) {
		MvcTestResult created = post("/api/activities", Map.of("heldOn", heldOn.toString(), "startTime", "19:00",
				"endTime", "21:00", "category", "READING", "title", title, "content", ""));
		assertThat(created).hasStatus(201);
		long id = json.readTree(created.getResponse().getContentAsByteArray()).get("activity").get("id").asLong();
		for (int i = 0; i < total; i++) {
			MvcTestResult r = post("/api/activities/" + id + "/tasks", Map.of("content", "準備 " + i));
			assertThat(r).hasStatus(201);
			if (i < done) {
				JsonNode list = json.readTree(r.getResponse().getContentAsByteArray());
				long taskId = list.get(i).get("id").asLong();
				assertThat(put("/api/tasks/" + taskId + "/done", Map.of("done", true, "version", 0))).hasStatus(200);
			}
		}
		return id;
	}

	private MvcTestResult put(String uri, Map<String, ?> b) {
		return mvc.put().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b)).exchange();
	}

	private JsonNode notices() {
		MvcTestResult r = mvc.get().uri("/api/notices").exchange();
		assertThat(r).hasStatus(200);
		return json.readTree(r.getResponse().getContentAsByteArray());
	}

	private long member(String name) {
		MvcTestResult r = post("/api/members", Map.of("name", name, "joinedOn", today.minusYears(1).toString()));
		assertThat(r).hasStatus(201);
		return json.readTree(r.getResponse().getContentAsByteArray()).get("id").asLong();
	}

	private void activity(LocalDate heldOn) {
		assertThat(post("/api/activities", Map.of("heldOn", heldOn.toString(), "startTime", "19:00", "endTime", "21:00",
				"category", "READING", "title", "架空の読書会", "content", "")))
			.hasStatus(201);
	}

	private MvcTestResult post(String uri, Map<String, ?> b) {
		return mvc.post().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b)).exchange();
	}

}
