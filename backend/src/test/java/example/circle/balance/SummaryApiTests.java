package example.circle.balance;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 月・年の収支の計算のテスト（E-3・E-5・E-6・D-5・D-12・D-13、要件 3.2 の例 3・4、#83） */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class SummaryApiTests {

	@Autowired
	MockMvcTester mvc;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	JsonMapper json;

	@BeforeEach
	@AfterEach
	void wipe() {
		jdbc.sql("DELETE FROM expenses").update();
		jdbc.sql("DELETE FROM opening_balance").update();
		jdbc.sql("DELETE FROM fee_payments").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
	}

	@Test
	void 例3_初期残高0円なら_差額も繰越も21000() {
		register("2026-06", 0);
		example3("2026-06");
		JsonNode m = month("2026-06");
		assertThat(m.get("carryIn").asLong()).isZero();
		assertThat(m.get("income").asLong()).isEqualTo(45_000);
		assertThat(m.get("expense").asLong()).isEqualTo(24_000);
		assertThat(m.get("net").asLong()).isEqualTo(21_000);
		assertThat(m.get("carryOut").asLong()).isEqualTo(21_000);
	}

	@Test
	void 例3_初期残高50000円なら_差額は21000で_繰越は71000() {
		register("2026-06", 50_000);
		example3("2026-06");
		JsonNode m = month("2026-06");
		assertThat(m.get("carryIn").asLong()).isEqualTo(50_000);
		assertThat(m.get("net").asLong()).isEqualTo(21_000);
		assertThat(m.get("carryOut").asLong()).isEqualTo(71_000);
	}

	@Test
	void 区分ごとの内訳は_支出のある区分だけを決まった順で返す() {
		register("2026-06", 0);
		example3("2026-06");
		JsonNode b = month("2026-06").get("expenseByCategory");
		assertThat(b.size()).isEqualTo(4);
		assertThat(b.get(0).get("category").asString()).isEqualTo("FACILITY");
		assertThat(b.get(0).get("amount").asLong()).isEqualTo(4_000);
		assertThat(b.get(1).get("category").asString()).isEqualTo("BOOK");
		assertThat(b.get(2).get("category").asString()).isEqualTo("SUPPLIES");
		assertThat(b.get(3).get("category").asString()).isEqualTo("SALARY");
	}

	@Test
	void 記録の無い月は_前月の繰越をそのまま翌月に送る() {
		register("2026-06", 50_000);
		example3("2026-06");
		JsonNode july = month("2026-07");
		assertThat(july.get("carryIn").asLong()).isEqualTo(71_000);
		assertThat(july.get("net").asLong()).isZero();
		assertThat(july.get("carryOut").asLong()).isEqualTo(71_000);
		assertThat(month("2026-12").get("carryOut").asLong()).isEqualTo(71_000); // 何か月先でも送られる
	}

	@Test
	void 会費は受け取った日の月の収入に入る_D5() {
		register("2026-05", 0);
		long member = member("架空 一郎");
		payment(member, "2026-05", "2026-06-02"); // 5 月分を 6 月に受け取った
		assertThat(month("2026-05").get("income").asLong()).isZero();
		assertThat(month("2026-06").get("income").asLong()).isEqualTo(3_000);
		assertThat(month("2026-06").get("carryOut").asLong()).isEqualTo(3_000);
	}

	@Test
	void 未払いは参考の数字で_収入_差額_繰越には入れない_D61() {
		register("2026-01", 0);
		long paid = member("架空 払った人");
		member("架空 未払いの人");
		activity("2026-03-07"); // 2 人とも出席（日が過ぎている）
		payment(paid, "2026-03", "2026-03-10");

		JsonNode m = month("2026-03");
		assertThat(m.get("unpaidCount").asInt()).isEqualTo(1);
		assertThat(m.get("unpaidAmount").asLong()).isEqualTo(3_000); // 1 人 × 月会費
		assertThat(m.get("income").asLong()).isEqualTo(3_000); // 受け取った分だけ
		assertThat(m.get("net").asLong()).isEqualTo(3_000);
		assertThat(m.get("carryOut").asLong()).isEqualTo(3_000);
		assertThat(month("2026-04").get("unpaidCount").asInt()).isZero();
		assertThat(month("2026-04").get("carryIn").asLong()).isEqualTo(3_000);

		JsonNode y = year(2026);
		assertThat(y.get("unpaidCount").asInt()).isEqualTo(1);
		assertThat(y.get("unpaidAmount").asLong()).isEqualTo(3_000);
		assertThat(y.get("income").asLong()).isEqualTo(3_000);
		assertThat(y.get("months").get(2).get("unpaidAmount").asLong()).isEqualTo(3_000);
	}

	@Test
	void 繰越がマイナスでも止めずに返す_D12() {
		register("2026-06", 1_000);
		expense("2026-06-10", "BOOK", 5_000);
		JsonNode m = month("2026-06");
		assertThat(m.get("net").asLong()).isEqualTo(-5_000);
		assertThat(m.get("carryOut").asLong()).isEqualTo(-4_000);
		assertThat(month("2026-07").get("carryIn").asLong()).isEqualTo(-4_000);
	}

	@Test
	void 初期残高が未登録なら_繰越は返さず_収入と支出は返す() {
		expense("2026-06-10", "BOOK", 5_000);
		JsonNode m = month("2026-06");
		assertThat(m.get("openingRegistered").asBoolean()).isFalse();
		assertThat(m.get("carryIn").isNull()).isTrue();
		assertThat(m.get("carryOut").isNull()).isTrue();
		assertThat(m.get("expense").asLong()).isEqualTo(5_000);
	}

	@Test
	void 初期残高の月より前の月は_繰越を返さない() {
		register("2026-06", 10_000);
		JsonNode may = month("2026-05");
		assertThat(may.get("openingRegistered").asBoolean()).isTrue();
		assertThat(may.get("carryIn").isNull()).isTrue();
		assertThat(may.get("carryOut").isNull()).isTrue();
	}

	@Test
	void 例4_年の収支は_月ごとの表と年の合計() {
		register("2026-01", 0);
		for (int m = 1; m <= 12; m++) {
			String month = String.format("2026-%02d", m);
			example3(month);
		}
		JsonNode y = year(2026);
		assertThat(y.get("months").size()).isEqualTo(12);
		assertThat(y.get("income").asLong()).isEqualTo(45_000L * 12);
		assertThat(y.get("expense").asLong()).isEqualTo(24_000L * 12);
		assertThat(y.get("net").asLong()).isEqualTo(252_000);
		assertThat(y.get("carryIn").asLong()).isZero();
		assertThat(y.get("carryOut").asLong()).isEqualTo(252_000);
		assertThat(y.get("months").get(11).get("carryIn").asLong()).isEqualTo(231_000);
	}

	@Test
	void 年が変わっても_繰越は前の年から続く() {
		register("2025-12", 100);
		expense("2025-12-20", "BOOK", 40);
		JsonNode y = year(2026);
		assertThat(y.get("carryIn").asLong()).isEqualTo(60);
		assertThat(y.get("carryOut").asLong()).isEqualTo(60);
		// 2025 年は 12 月から使い始めた。1〜11 月は繰越なし（年の「1 月の前月からの繰越」も無し）、12 月末は 60
		assertThat(year(2025).get("carryIn").isNull()).isTrue();
		assertThat(year(2025).get("months").get(0).get("carryIn").isNull()).isTrue();
		assertThat(year(2025).get("carryOut").asLong()).isEqualTo(60);
	}

	@Test
	void 範囲の外の年と月は断る() {
		assertThat(mvc.get().uri("/api/balance/month?month=1999-12").exchange()).hasStatus(400);
		assertThat(mvc.get().uri("/api/balance/year?year=2101").exchange()).hasStatus(400);
		assertThat(mvc.get().uri("/api/balance/month?month=abc").exchange()).hasStatus(400);
	}

	// ---- 道具 ----

	/** 例 3: 会費 15 人 × 3,000 円 = 45,000 円。支出 4,000 + 7,000 + 3,000 + 10,000 = 24,000 円 */
	private void example3(String month) {
		for (int i = 0; i < 15; i++) {
			long member = member("架空 " + month + " " + i);
			payment(member, month, month + "-05");
		}
		expense(month + "-02", "FACILITY", 4_000);
		expense(month + "-03", "BOOK", 7_000);
		expense(month + "-04", "SUPPLIES", 3_000);
		expense(month + "-25", "SALARY", 10_000);
	}

	private void register(String startMonth, int amount) {
		assertThat(post("/api/opening-balance", Map.of("startMonth", startMonth, "amount", amount))).hasStatus(201);
	}

	private void expense(String on, String category, int amount) {
		Map<String, Object> b = new HashMap<>();
		b.put("spentOn", on);
		b.put("category", category);
		b.put("amount", amount);
		assertThat(post("/api/expenses", b)).hasStatus(201);
	}

	private void activity(String heldOn) {
		assertThat(post("/api/activities", Map.of("heldOn", heldOn, "startTime", "19:00", "endTime", "21:00", "category",
				"READING", "title", "架空の読書会", "content", ""))).hasStatus(201);
	}

	private long member(String name) {
		MvcTestResult r = post("/api/members", Map.of("name", name, "joinedOn", "2025-01-01"));
		assertThat(r).hasStatus(201);
		return read(r).get("id").asLong();
	}

	/** 支払いを直接入れる（出席の条件や今日までの決まりは会費のテストで確かめているため、ここは計算だけを見る） */
	private void payment(long memberId, String targetMonth, String receivedOn) {
		jdbc.sql("INSERT INTO fee_payments (member_id, target_month, received_on, amount)"
				+ " VALUES (:m, :t::date, :r::date, 3000)")
			.param("m", memberId)
			.param("t", targetMonth + "-01")
			.param("r", receivedOn)
			.update();
	}

	private JsonNode month(String m) {
		MvcTestResult r = mvc.get().uri("/api/balance/month?month=" + m).exchange();
		assertThat(r).hasStatus(200);
		return read(r);
	}

	private JsonNode year(int y) {
		MvcTestResult r = mvc.get().uri("/api/balance/year?year=" + y).exchange();
		assertThat(r).hasStatus(200);
		return read(r);
	}

	private JsonNode read(MvcTestResult r) {
		return json.readTree(r.getResponse().getContentAsByteArray());
	}

	private MvcTestResult post(String uri, Map<String, ?> b) {
		return mvc.post().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b)).exchange();
	}

}
