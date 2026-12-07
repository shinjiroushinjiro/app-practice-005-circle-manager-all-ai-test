package example.circle.fee;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.HashMap;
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
 * 月会費の API のテスト（F-1〜F-3・D-4〜D-6・D-22・D-23、#38）。
 * 決まった月は去年の 3 月（今日に左右されない）。「日が過ぎたか」は今日からの相対で作る。
 * 日本の 0 時をまたいで動くと、テストとサーバーの「今日」がずれて失敗することがある（もう一度動かす）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class FeeApiTests {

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

	// ---- 未払いの一覧（F-3） ----

	@Test
	void 例1_出席して払った人は払い済み_出席して払わない人は未払い_休止と全部欠席と中止だけは集めない() {
		int y = today.getYear() - 1;
		LocalDate joined = LocalDate.of(y - 1, 1, 1);
		long a = member("架空 A", joined);
		long b = member("架空 B", joined);
		long c = member("架空 C", joined);
		long d = member("架空 D", joined);
		long e = member("架空 E", joined);
		pause(c); // 休止中は、活動の対象にならない
		long d7 = activityId(LocalDate.of(y, 3, 7));
		long d14 = activityId(LocalDate.of(y, 3, 14));
		long d21 = activityId(LocalDate.of(y, 3, 21));
		long d28 = activityId(LocalDate.of(y, 3, 28));
		cancel(d14);
		absent(d7, b);
		absent(d28, b);
		for (long act : new long[] { d7, d21, d28 }) {
			absent(act, d);
			absent(act, e);
		}
		// 中止の前に E が出る予定だったことは、中止の印で数えなくなる
		assertThat(record(a, YearMonth.of(y, 3), LocalDate.of(y, 3, 7), 0)).hasStatus(201);

		JsonNode m = month(YearMonth.of(y, 3));
		assertThat(m.get("activities").size()).isEqualTo(4);
		assertThat(fee(m, a)).isEqualTo("PAID");
		assertThat(fee(m, b)).isEqualTo("UNPAID");
		assertThat(row(m, c)).isNull();
		assertThat(fee(m, d)).isEqualTo("NONE");
		assertThat(fee(m, e)).isEqualTo("NONE");
		assertThat(m.get("unpaidCount").asInt()).isEqualTo(1);
		assertThat(m.get("unpaidAmount").asLong()).isEqualTo(3000); // 未払い 1 人 × 月会費 3,000 円（D-60）
		// マスの中身: B は 7 日欠席・14 日中止・21 日出席・28 日欠席
		assertThat(row(m, b).get("cells").toString()).isEqualTo("[\"ABSENT\",\"CANCELLED\",\"PRESENT\",\"ABSENT\"]");
		assertThat(row(m, a).get("payment").get("amount").asInt()).isEqualTo(3000);
	}

	@Test
	void 例1のB_出席した日が過ぎるまでは未払いにならない_D6() {
		long b = member("架空 B", today.minusYears(1));
		activityId(today); // 今日の活動は、まだ集める日が来ていない
		JsonNode m = month(YearMonth.from(today));
		assertThat(fee(m, b)).isEqualTo("NOT_YET");
		assertThat(m.get("unpaidCount").asInt()).isZero();
		assertThat(m.get("unpaidAmount").asLong()).isZero();

		long b2 = member("架空 B2", today.minusYears(1));
		LocalDate yesterday = today.minusDays(1);
		activityId(yesterday);
		assertThat(fee(month(YearMonth.from(yesterday)), b2)).isEqualTo("UNPAID");
	}

	@Test
	void 出席した後に休止や退会しても未払いは出し続ける_D22_D23() {
		long p = member("架空 休止", today.minusYears(1));
		long l = member("架空 退会", today.minusYears(1));
		LocalDate past = today.minusDays(3);
		activityId(past);
		pause(p);
		leave(l);
		JsonNode m = month(YearMonth.from(past));
		assertThat(fee(m, p)).isEqualTo("UNPAID");
		assertThat(fee(m, l)).isEqualTo("UNPAID");
		assertThat(row(m, l).get("memberStatus").asString()).isEqualTo("LEFT");
		// 退会した人の分も記録できる
		assertThat(record(l, YearMonth.from(past), today, 0)).hasStatus(201);
	}

	// ---- 支払いの記録（F-1・F-2） ----

	@Test
	void 金額は設定の月会費で決まり_設定を変えても過去の記録は変わらない_D4() {
		long a = member("架空 一郎", today.minusYears(1));
		long b = member("架空 二郎", today.minusYears(1));
		activityId(today);
		YearMonth ym = YearMonth.from(today);
		assertThat(record(a, ym, today, 0)).hasStatus(201);

		MvcTestResult changed = put("/api/fees/settings", Map.of("monthlyFee", 3500, "version", 0));
		assertThat(changed).hasStatus(200);
		assertThat(changed).bodyJson().extractingPath("$.monthlyFee").isEqualTo(3500);
		assertThat(changed).bodyJson().extractingPath("$.version").isEqualTo(1);

		assertThat(record(b, ym, today, 1)).hasStatus(201);
		JsonNode m = month(ym);
		assertThat(row(m, a).get("payment").get("amount").asInt()).isEqualTo(3000);
		assertThat(row(m, b).get("payment").get("amount").asInt()).isEqualTo(3500);
		assertThat(m.get("monthlyFee").asInt()).isEqualTo(3500);
	}

	@Test
	void 画面から金額を送っても使わない() {
		long a = member("架空 一郎", today.minusYears(1));
		activityId(today);
		Map<String, Object> b = new HashMap<>(Map.of("memberId", a, "targetMonth", YearMonth.from(today).toString(),
				"receivedOn", today.toString(), "feeVersion", 0));
		b.put("amount", 1);
		assertThat(post("/api/fees/payments", b)).hasStatus(201);
		assertThat(jdbc.sql("SELECT amount FROM fee_payments").query(Integer.class).single()).isEqualTo(3000);
	}

	@Test
	void 古い画面の月会費で記録すると断る() {
		long a = member("架空 一郎", today.minusYears(1));
		activityId(today);
		assertThat(put("/api/fees/settings", Map.of("monthlyFee", 3500, "version", 0))).hasStatus(200);
		MvcTestResult r = record(a, YearMonth.from(today), today, 0);
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("STALE");
		assertThat(r).bodyJson().extractingPath("$.message").asString().contains("3,500 円");
	}

	@Test
	void 同じ人と同じ月の2回目は断る_F2() {
		long a = member("架空 一郎", today.minusYears(1));
		activityId(today);
		YearMonth ym = YearMonth.from(today);
		assertThat(record(a, ym, today, 0)).hasStatus(201);
		MvcTestResult again = record(a, ym, today, 0);
		assertThat(again).hasStatus(409);
		assertThat(again).bodyJson().extractingPath("$.code").isEqualTo("RULE");
		assertThat(jdbc.sql("SELECT count(*) FROM fee_payments").query(Long.class).single()).isEqualTo(1);
	}

	@Test
	void 前の月の会費を次の月に受け取れる_D5() {
		long a = member("架空 一郎", today.minusYears(1));
		YearMonth last = YearMonth.from(today).minusMonths(1);
		activityId(last.atDay(1));
		assertThat(record(a, last, today, 0)).hasStatus(201);
		assertThat(row(month(last), a).get("payment").get("receivedOn").asString()).isEqualTo(today.toString());
	}

	@Test
	void 入力の間違いを断る() {
		long a = member("架空 一郎", today.minusYears(1));
		YearMonth ym = YearMonth.from(today);
		MvcTestResult future = record(a, ym, today.plusDays(1), 0);
		assertThat(future).hasStatus(400);
		assertThat(future).bodyJson().extractingPath("$.fieldErrors.receivedOn").isNotNull();
		assertThat(record(a, YearMonth.of(1999, 12), today, 0)).hasStatus(400);
		assertThat(post("/api/fees/payments", Map.of("memberId", a))).hasStatus(400);
		assertThat(record(a + 999, ym, today, 0)).hasStatus(404);
		assertThat(mvc.get().uri("/api/fees?month=1999-01").exchange()).hasStatus(400);
		assertThat(mvc.get().uri("/api/fees?month=abc").exchange()).hasStatus(400);
		assertThat(mvc.get().uri("/api/fees").exchange()).hasStatus(400);
	}

	@Test
	void 集めない月の人は記録できない_D24() {
		int y = today.getYear() - 1;
		long a = member("架空 欠席", LocalDate.of(y - 1, 1, 1));
		long other = member("架空 出席", LocalDate.of(y - 1, 1, 1));
		long act = activityId(LocalDate.of(y, 3, 7));
		absent(act, a);
		// 全部欠席の月・活動の無い月・中止だけの月は断る
		MvcTestResult r = record(a, YearMonth.of(y, 3), today, 0);
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.message").asString().contains("集めない月");
		assertThat(record(other, YearMonth.of(y, 4), today, 0)).hasStatus(409);
		long cancelled = activityId(LocalDate.of(y, 5, 7));
		cancel(cancelled);
		assertThat(record(other, YearMonth.of(y, 5), today, 0)).hasStatus(409);
		assertThat(record(other, YearMonth.of(y, 3), today, 0)).hasStatus(201);
		assertThat(jdbc.sql("SELECT count(*) FROM fee_payments").query(Long.class).single()).isEqualTo(1);
	}

	// ---- 支払いの履歴と取り消し（F-5・F-6） ----

	@Test
	void 履歴はその人の支払いを新しい月から並べる_F5() {
		long a = member("架空 一郎", today.minusYears(1));
		long other = member("架空 二郎", today.minusYears(1));
		YearMonth thisMonth = YearMonth.from(today);
		YearMonth last = thisMonth.minusMonths(1);
		activityId(last.atDay(1));
		activityId(today);
		assertThat(record(a, last, today, 0)).hasStatus(201);
		assertThat(record(a, thisMonth, today, 0)).hasStatus(201);
		assertThat(record(other, thisMonth, today, 0)).hasStatus(201);

		MvcTestResult r = mvc.get().uri("/api/fees/payments?memberId=" + a).exchange();
		assertThat(r).hasStatus(200);
		JsonNode list = body(r);
		assertThat(list.size()).isEqualTo(2);
		assertThat(list.get(0).get("targetMonth").asString()).isEqualTo(thisMonth.toString());
		assertThat(list.get(1).get("targetMonth").asString()).isEqualTo(last.toString());
		assertThat(list.get(0).get("amount").asInt()).isEqualTo(3000);
		assertThat(list.get(0).get("receivedOn").asString()).isEqualTo(today.toString());

		assertThat(mvc.get().uri("/api/fees/payments?memberId=" + (a + 999)).exchange()).hasStatus(404);
		assertThat(mvc.get().uri("/api/fees/payments").exchange()).hasStatus(400);
	}

	@Test
	void 取り消すと未払いに戻り_2回目は見つからない_F6() {
		long a = member("架空 一郎", today.minusYears(1));
		LocalDate past = today.minusDays(3);
		activityId(past);
		YearMonth ym = YearMonth.from(past);
		assertThat(record(a, ym, today, 0)).hasStatus(201);
		long paymentId = body(mvc.get().uri("/api/fees/payments?memberId=" + a).exchange()).get(0).get("id").asLong();

		// 人が違えば消さない（番号の打ち間違いで、別の人の記録を消さない）・人が無ければ断る
		assertThat(mvc.delete().uri("/api/fees/payments/" + paymentId + "?memberId=" + (a + 999)).exchange())
			.hasStatus(404);
		assertThat(mvc.delete().uri("/api/fees/payments/" + paymentId).exchange()).hasStatus(400);
		assertThat(fee(month(ym), a)).isEqualTo("PAID");

		assertThat(deletePayment(paymentId, a)).hasStatus(204);
		assertThat(fee(month(ym), a)).isEqualTo("UNPAID");
		MvcTestResult again = deletePayment(paymentId, a);
		assertThat(again).hasStatus(404);
		assertThat(again).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
		// 取り消した後は、記録し直せる
		assertThat(record(a, ym, today, 0)).hasStatus(201);
	}

	@Test
	void 支払いを全部取り消せば_記録の無い人として消せる() {
		long a = member("架空 一郎", today.plusDays(1)); // 先の活動だけの人（過去の出欠を持たない）
		activityId(today.plusDays(1));
		YearMonth ym = YearMonth.from(today.plusDays(1));
		assertThat(record(a, ym, today, 0)).hasStatus(201);
		long paymentId = body(mvc.get().uri("/api/fees/payments?memberId=" + a).exchange()).get(0).get("id").asLong();
		assertThat(deletePayment(paymentId, a)).hasStatus(204);
		int version = body(mvc.get().uri("/api/members/" + a).exchange()).get("version").asInt();
		assertThat(mvc.delete().uri("/api/members/" + a + "?version=" + version).exchange()).hasStatus(204);
	}

	// ---- 月会費の設定（D-4） ----

	@Test
	void 月会費は1から100万円まで_古い版は断る() {
		assertThat(put("/api/fees/settings", Map.of("monthlyFee", 0, "version", 0))).hasStatus(400);
		assertThat(put("/api/fees/settings", Map.of("monthlyFee", 1_000_001, "version", 0))).hasStatus(400);
		assertThat(put("/api/fees/settings", Map.of("monthlyFee", 1_000_000, "version", 0))).hasStatus(200);
		MvcTestResult stale = put("/api/fees/settings", Map.of("monthlyFee", 2000, "version", 0));
		assertThat(stale).hasStatus(409);
		assertThat(stale).bodyJson().extractingPath("$.code").isEqualTo("STALE");
		MvcTestResult got = mvc.get().uri("/api/fees/settings").exchange();
		assertThat(got).bodyJson().extractingPath("$.monthlyFee").isEqualTo(1_000_000);
	}

	// ---- メンバーとの関係（4.3） ----

	@Test
	void 会費の記録がある人は消せない() {
		long a = member("架空 一郎", today.minusYears(1));
		activityId(today);
		assertThat(record(a, YearMonth.from(today), today, 0)).hasStatus(201);
		int version = body(mvc.get().uri("/api/members/" + a).exchange()).get("version").asInt();
		MvcTestResult r = mvc.delete().uri("/api/members/" + a + "?version=" + version).exchange();
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.message").asString().contains("会費");
	}

	// ---- 補助 ----

	private MvcTestResult record(long memberId, YearMonth month, LocalDate receivedOn, int feeVersion) {
		return post("/api/fees/payments", Map.of("memberId", memberId, "targetMonth", month.toString(), "receivedOn",
				receivedOn.toString(), "feeVersion", feeVersion));
	}

	private MvcTestResult deletePayment(long paymentId, long memberId) {
		return mvc.delete().uri("/api/fees/payments/" + paymentId + "?memberId=" + memberId).exchange();
	}

	private JsonNode month(YearMonth month) {
		MvcTestResult r = mvc.get().uri("/api/fees?month=" + month).exchange();
		assertThat(r).hasStatus(200);
		return body(r);
	}

	private static JsonNode row(JsonNode m, long memberId) {
		for (JsonNode r : m.get("rows")) {
			if (r.get("memberId").asLong() == memberId) {
				return r;
			}
		}
		return null;
	}

	private static String fee(JsonNode m, long memberId) {
		JsonNode r = row(m, memberId);
		assertThat(r).as("行がある").isNotNull();
		return r.get("fee").asString();
	}

	private long member(String name, LocalDate joinedOn) {
		MvcTestResult r = post("/api/members", Map.of("name", name, "joinedOn", joinedOn.toString()));
		assertThat(r).hasStatus(201);
		return body(r).get("id").asLong();
	}

	private void pause(long memberId) {
		changeStatus(memberId, "PAUSED");
	}

	private void leave(long memberId) {
		changeStatus(memberId, "LEFT");
	}

	private void changeStatus(long memberId, String status) {
		int version = body(mvc.get().uri("/api/members/" + memberId).exchange()).get("version").asInt();
		assertThat(put("/api/members/" + memberId + "/status", Map.of("status", status, "version", version)))
			.hasStatus(200);
	}

	private long activityId(LocalDate heldOn) {
		MvcTestResult r = post("/api/activities", Map.of("heldOn", heldOn.toString(), "startTime", "19:00", "endTime",
				"21:00", "category", "READING", "title", "架空の読書会", "content", ""));
		assertThat(r).hasStatus(201);
		return body(r).get("activity").get("id").asLong();
	}

	private void absent(long activityId, long memberId) {
		assertThat(put("/api/activities/" + activityId + "/attendances/" + memberId, Map.of("absent", true)))
			.hasStatus(200);
	}

	private void cancel(long activityId) {
		int version = body(mvc.get().uri("/api/activities/" + activityId).exchange()).get("activity").get("version").asInt();
		assertThat(put("/api/activities/" + activityId + "/cancelled", Map.of("cancelled", true, "version", version)))
			.hasStatus(200);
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
