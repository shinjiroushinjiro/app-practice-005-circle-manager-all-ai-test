package example.circle.member;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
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
 * 参加状況（A-8）と最後に出席した日（M-4）の API のテスト（決定事項 D-19・D-20、#32）。
 * 日付は「今日（日本）」からの相対で作る。月ごとの数は、去年の決まった日付で確かめる（今日に左右されない）。
 * 日本の 0 時をまたいで動くと、テストとサーバーの「今日」がずれて失敗することがある（ActivityApiTests と同じ。もう一度動かす）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class ParticipationApiTests {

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

	// ---- 最後に出席した日（M-4・D-19） ----

	@Test
	void 最後の出席は欠席と中止と今日以降を除いた一番新しい日() {
		long m = member("架空 一郎", today.minusYears(1));
		activityId(today.minusDays(30));
		long absent = activityId(today.minusDays(20));
		long cancelled = activityId(today.minusDays(10));
		activityId(today); // 今日はまだ数えない
		activityId(today.plusDays(7));
		assertThat(absent(absent, m)).hasStatus(200);
		cancel(cancelled);

		assertThat(lastAttended(m)).isEqualTo(today.minusDays(30).toString());
		// 一覧でも同じ
		JsonNode list = body(mvc.get().uri("/api/members").exchange());
		assertThat(list.get(0).get("lastAttendedOn").asString()).isEqualTo(today.minusDays(30).toString());
	}

	@Test
	void まだ出席していなければ最後の出席は空() {
		long m = member("架空 二郎", today.minusDays(3));
		activityId(today.plusDays(1));
		assertThat(body(mvc.get().uri("/api/members/" + m).exchange()).get("lastAttendedOn").isNull()).isTrue();
	}

	@Test
	void 保存の返事にも最後の出席が入る() {
		long m = member("架空 三郎", today.minusYears(1));
		activityId(today.minusDays(5));
		int version = body(mvc.get().uri("/api/members/" + m).exchange()).get("version").asInt();
		MvcTestResult r = put("/api/members/" + m,
				Map.of("name", "架空 三郎", "joinedOn", today.minusYears(1).toString(), "memo", "", "version", version));
		assertThat(r).hasStatus(200);
		assertThat(r).bodyJson().extractingPath("$.lastAttendedOn").isEqualTo(today.minusDays(5).toString());
	}

	// ---- 参加状況（A-8・D-19・D-20） ----

	@Test
	void 月ごとに出席と対象を数え_欠席は対象だけ_中止と今日以降は数えない() {
		long m = member("架空 四郎", today.minusYears(2));
		// 去年の 3 月に 3 回（1 回は欠席、1 回は中止）
		int last = today.getYear() - 1;
		activityId(LocalDate.of(last, 3, 5));
		long absent = activityId(LocalDate.of(last, 3, 12));
		long cancelled = activityId(LocalDate.of(last, 3, 19));
		activityId(LocalDate.of(last, 11, 2));
		absent(absent, m);
		cancel(cancelled);

		JsonNode p = participation(m, last);
		assertThat(p.get("months").size()).isEqualTo(12);
		assertThat(month(p, 3)).isEqualTo("1/2");
		assertThat(month(p, 11)).isEqualTo("1/1");
		assertThat(month(p, 1)).isEqualTo("0/0");
		assertThat(p.get("attended").asInt()).isEqualTo(2);
		assertThat(p.get("target").asInt()).isEqualTo(3);
	}

	@Test
	void 今日と先の活動は今年の対象に入らない() {
		long m = member("架空 五郎", today.minusYears(1));
		activityId(today);
		activityId(today.plusDays(1));
		JsonNode p = participation(m, today.getYear());
		assertThat(p.get("target").asInt()).isZero();
	}

	@Test
	void 参加状況の返事に最後の出席と数えた日が入る() {
		long m = member("架空 八郎", today.minusYears(1));
		activityId(today.minusDays(4));
		JsonNode p = participation(m, today.getYear());
		assertThat(p.get("lastAttendedOn").asString()).isEqualTo(today.minusDays(4).toString());
		assertThat(p.get("asOf").asString()).isEqualTo(today.toString());
	}

	@Test
	void 対象者でなかった活動は数えない() {
		long m = member("架空 六郎", today.minusDays(1));
		// 入会日より前の活動は対象でない
		activityId(today.minusDays(2));
		JsonNode p = participation(m, today.minusDays(2).getYear());
		assertThat(p.get("target").asInt()).isZero();
	}

	@Test
	void 年が範囲の外か無ければ断り_居なければ404() {
		long m = member("架空 七郎", today.minusYears(1));
		MvcTestResult bad = mvc.get().uri("/api/members/" + m + "/participation?year=1999").exchange();
		assertThat(bad).hasStatus(400);
		assertThat(bad).bodyJson().extractingPath("$.fieldErrors.year").isNotNull();
		assertThat(mvc.get().uri("/api/members/" + m + "/participation").exchange()).hasStatus(400);
		assertThat(mvc.get().uri("/api/members/" + m + "/participation?year=abc").exchange()).hasStatus(400);
		assertThat(mvc.get().uri("/api/members/" + (m + 999) + "/participation?year=2026").exchange()).hasStatus(404);
	}

	// ---- 補助 ----

	private long member(String name, LocalDate joinedOn) {
		MvcTestResult r = post("/api/members", Map.of("name", name, "joinedOn", joinedOn.toString()));
		assertThat(r).hasStatus(201);
		return body(r).get("id").asLong();
	}

	private long activityId(LocalDate heldOn) {
		MvcTestResult r = post("/api/activities", Map.of("heldOn", heldOn.toString(), "startTime", "19:00", "endTime",
				"21:00", "category", "READING", "title", "架空の読書会", "content", ""));
		assertThat(r).hasStatus(201);
		return body(r).get("activity").get("id").asLong();
	}

	private MvcTestResult absent(long activityId, long memberId) {
		return put("/api/activities/" + activityId + "/attendances/" + memberId, Map.of("absent", true));
	}

	private void cancel(long activityId) {
		int version = body(mvc.get().uri("/api/activities/" + activityId).exchange()).get("activity").get("version").asInt();
		assertThat(put("/api/activities/" + activityId + "/cancelled", Map.of("cancelled", true, "version", version)))
			.hasStatus(200);
	}

	private String lastAttended(long memberId) {
		return body(mvc.get().uri("/api/members/" + memberId).exchange()).get("lastAttendedOn").asString();
	}

	private JsonNode participation(long memberId, int year) {
		MvcTestResult r = mvc.get().uri("/api/members/" + memberId + "/participation?year=" + year).exchange();
		assertThat(r).hasStatus(200);
		return body(r);
	}

	private static String month(JsonNode p, int month) {
		JsonNode m = p.get("months").get(month - 1);
		assertThat(m.get("month").asInt()).isEqualTo(month);
		return m.get("attended").asInt() + "/" + m.get("target").asInt();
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

}
