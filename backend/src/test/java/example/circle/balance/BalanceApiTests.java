package example.circle.balance;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.YearMonth;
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
import example.circle.common.TimeConfig;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 経費と初期残高の API のテスト（E-1・E-2・E-4・D-11・D-54〜D-57、#81） */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class BalanceApiTests {

	@Autowired
	MockMvcTester mvc;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	JsonMapper json;

	LocalDate today;

	@BeforeEach
	void clean() {
		wipe();
		today = LocalDate.now(TimeConfig.ZONE);
	}

	/** 予約や会費があると、ほかのテストが活動・メンバーを消せなくなるので、残さない */
	@AfterEach
	void wipe() {
		jdbc.sql("DELETE FROM expenses").update();
		jdbc.sql("DELETE FROM opening_balance").update();
		jdbc.sql("DELETE FROM reservations").update();
		jdbc.sql("DELETE FROM fee_payments").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
	}

	@Test
	void 経費を登録し_月ごとに日付の順で読み_直し_消せる() {
		JsonNode a = expense(today.withDayOfMonth(1).plusDays(4), "BOOK", 7000, "読書会の本");
		expense(today.withDayOfMonth(1), "SUPPLIES", 3000, null);
		assertThat(a.get("version").asInt()).isZero();
		assertThat(a.get("memo").asString()).isEqualTo("読書会の本");
		assertThat(a.get("reservationId").isNull()).isTrue(); // 予約と関係ない経費は null（0 ではない）

		JsonNode list = month(YearMonth.from(today));
		assertThat(list.size()).isEqualTo(2);
		assertThat(list.get(0).get("category").asString()).isEqualTo("SUPPLIES"); // 日付の早い順
		assertThat(list.get(0).get("memo").asString()).isEmpty();
		assertThat(list.get(0).get("reservationId").isNull()).isTrue(); // 読み直した一覧でも null
		assertThat(month(YearMonth.from(today).plusMonths(1)).size()).isZero();

		long id = a.get("id").asLong();
		MvcTestResult updated = put("/api/expenses/" + id, Map.of("spentOn", today.withDayOfMonth(1).toString(),
				"category", "COMMUNICATION", "amount", 1500, "memo", "直した", "version", 0));
		assertThat(updated).hasStatus(200);
		assertThat(read(updated).get("version").asInt()).isEqualTo(1);
		assertThat(read(updated).get("amount").asInt()).isEqualTo(1500);

		assertThat(mvc.delete().uri("/api/expenses/" + id).exchange()).hasStatus(204);
		assertThat(month(YearMonth.from(today)).size()).isEqualTo(1);
		assertThat(mvc.delete().uri("/api/expenses/" + id).exchange()).hasStatus(404);
	}

	@Test
	void 金額_区分_メモ_日付の決まりを守る() {
		assertThat(postExpense(today, "BOOK", 0, null)).hasStatus(400);
		assertThat(postExpense(today, "BOOK", 1_000_001, null)).hasStatus(400);
		assertThat(postExpense(today, "ほかの区分", 100, null)).hasStatus(400);
		assertThat(postExpense(today, "BOOK", 100, "あ".repeat(101))).hasStatus(400);
		assertThat(postExpense(LocalDate.of(1999, 12, 31), "BOOK", 100, null)).hasStatus(400);
		assertThat(postExpense(today, "BOOK", 1_000_000, "あ".repeat(100))).hasStatus(201); // 境目は入る
		assertThat(postExpense(today, "BOOK", 1, null)).hasStatus(201);
		assertThat(postExpense(today.plusMonths(2), "BOOK", 100, null)).hasStatus(201); // 先の日付も入る（D-54）
	}

	@Test
	void 古い版で直そうとしたら断り_消された経費は見つからない() {
		long id = expense(today, "BOOK", 100, null).get("id").asLong();
		assertThat(put("/api/expenses/" + id, update(200, 0))).hasStatus(200);
		MvcTestResult stale = put("/api/expenses/" + id, update(300, 0));
		assertThat(stale).hasStatus(409);
		assertThat(read(stale).get("code").asString()).isEqualTo("STALE");
		assertThat(month(YearMonth.from(today)).get(0).get("amount").asInt()).isEqualTo(200); // 古い画面は上書きできない
		assertThat(mvc.delete().uri("/api/expenses/" + id).exchange()).hasStatus(204);
		assertThat(put("/api/expenses/" + id, update(300, 1))).hasStatus(404);
	}

	@Test
	void 初期残高は未登録なら未登録と返し_1回だけ登録でき_版で直せる() {
		JsonNode none = read(mvc.get().uri("/api/opening-balance").exchange());
		assertThat(none.get("registered").asBoolean()).isFalse();
		assertThat(none.get("amount").isNull()).isTrue(); // 0 円とは返さない

		MvcTestResult made = post("/api/opening-balance", Map.of("startMonth", "2026-04", "amount", 30000));
		assertThat(made).hasStatus(201);
		assertThat(read(made).get("startMonth").asString()).isEqualTo("2026-04");
		assertThat(read(made).get("amount").asInt()).isEqualTo(30000);

		MvcTestResult again = post("/api/opening-balance", Map.of("startMonth", "2026-05", "amount", 1));
		assertThat(again).hasStatus(409);
		assertThat(read(mvc.get().uri("/api/opening-balance").exchange()).get("amount").asInt()).isEqualTo(30000);

		MvcTestResult changed = put("/api/opening-balance", Map.of("startMonth", "2026-03", "amount", 0, "version", 0));
		assertThat(changed).hasStatus(200);
		assertThat(read(changed).get("version").asInt()).isEqualTo(1);
		assertThat(read(changed).get("amount").asInt()).isZero(); // 0 円は入る
		assertThat(put("/api/opening-balance", Map.of("startMonth", "2026-03", "amount", 5, "version", 0)))
			.hasStatus(409);
	}

	@Test
	void 初期残高の金額と月の決まり() {
		assertThat(post("/api/opening-balance", Map.of("startMonth", "2026-04", "amount", -1))).hasStatus(400);
		assertThat(post("/api/opening-balance", Map.of("startMonth", "2026-04", "amount", 10_000_001))).hasStatus(400);
		assertThat(post("/api/opening-balance", Map.of("startMonth", "1999-12", "amount", 1))).hasStatus(400);
		assertThat(post("/api/opening-balance", Map.of("startMonth", "2026-04", "amount", 10_000_000))).hasStatus(201);
	}

	@Test
	void 初期残高の月より前の経費と会費は断る_D11() {
		assertThat(post("/api/opening-balance", Map.of("startMonth", "2026-04", "amount", 0))).hasStatus(201);
		MvcTestResult before = postExpense(LocalDate.of(2026, 3, 31), "BOOK", 100, null);
		assertThat(before).hasStatus(400);
		assertThat(read(before).get("fieldErrors").get("spentOn").asString()).contains("2026年4月");
		assertThat(postExpense(LocalDate.of(2026, 4, 1), "BOOK", 100, null)).hasStatus(201); // その月の 1 日は入る

		long member = member();
		MvcTestResult fee = post("/api/fees/payments", Map.of("memberId", member, "targetMonth", "2026-04",
				"receivedOn", "2026-03-30", "feeVersion", 0));
		assertThat(fee).hasStatus(400);
		assertThat(read(fee).get("fieldErrors").get("receivedOn").asString()).contains("2026年4月");
	}

	@Test
	void 初期残高が未登録なら_古い日付の経費も入る_D55() {
		assertThat(postExpense(LocalDate.of(2020, 1, 5), "BOOK", 100, null)).hasStatus(201);
	}

	@Test
	void 使い始めの月は_すでにある記録の一番古い月より後にできない_D55() {
		assertThat(postExpense(LocalDate.of(2026, 2, 10), "BOOK", 100, null)).hasStatus(201);
		MvcTestResult late = post("/api/opening-balance", Map.of("startMonth", "2026-03", "amount", 0));
		assertThat(late).hasStatus(400);
		assertThat(read(late).get("fieldErrors").get("startMonth").asString()).contains("2026年2月");
		assertThat(read(mvc.get().uri("/api/opening-balance").exchange()).get("registered").asBoolean()).isFalse();
		assertThat(post("/api/opening-balance", Map.of("startMonth", "2026-02", "amount", 0))).hasStatus(201); // 同じ月は入る
		assertThat(put("/api/opening-balance", Map.of("startMonth", "2026-03", "amount", 0, "version", 0)))
			.hasStatus(400); // 直す時も同じ
		assertThat(put("/api/opening-balance", Map.of("startMonth", "2026-01", "amount", 0, "version", 0)))
			.hasStatus(200); // 前の月へは動かせる
	}

	@Test
	void 経費に入れる_確定の予約だけ_2回目は確かめて入れる_D57() {
		long confirmed = reservation(today.plusDays(3), "CONFIRMED");
		long pending = reservation(today.plusDays(4), "PENDING");
		long cancelled = reservation(today.plusDays(5), "CANCELLED");

		assertThat(postExpenseFor(pending, false)).hasStatus(409);
		assertThat(postExpenseFor(cancelled, false)).hasStatus(409);
		assertThat(postExpenseFor(999_999L, false)).hasStatus(404);

		MvcTestResult first = postExpenseFor(confirmed, false);
		assertThat(first).hasStatus(201);
		assertThat(read(first).get("reservationId").asLong()).isEqualTo(confirmed);

		MvcTestResult second = postExpenseFor(confirmed, false);
		assertThat(second).hasStatus(409);
		assertThat(read(second).get("code").asString()).isEqualTo("DUPLICATE_EXPENSE");
		assertThat(month(YearMonth.from(today.plusDays(3))).size()).isEqualTo(1); // 断られた分は入っていない

		assertThat(postExpenseFor(confirmed, true)).hasStatus(201); // 確かめたら 2 件目も入る
		assertThat(jdbc.sql("SELECT count(*) FROM expenses WHERE reservation_id = :id").param("id", confirmed)
			.query(Long.class).single()).isEqualTo(2L);
	}

	@Test
	void 同じ予約の経費に入れるが同時に届いても_1件だけ入り_もう1件は警告になる_D57() throws Exception {
		// 1 回では、たまたま順に処理されて見逃すので、予約を変えて何回も試す（鍵を弱くすると、どれかで 2 件入る）
		java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(2);
		try {
			for (int round = 0; round < 12; round++) {
				long confirmed = reservation(today.plusDays(3 + round), "CONFIRMED");
				java.util.concurrent.CountDownLatch go = new java.util.concurrent.CountDownLatch(1);
				java.util.List<java.util.concurrent.Future<Integer>> results = new java.util.ArrayList<>();
				for (int i = 0; i < 2; i++) {
					results.add(pool.submit(() -> {
						go.await();
						return postExpenseFor(confirmed, false).getResponse().getStatus();
					}));
				}
				go.countDown();
				java.util.List<Integer> statuses = new java.util.ArrayList<>();
				for (java.util.concurrent.Future<Integer> f : results) {
					statuses.add(f.get());
				}
				assertThat(statuses).as("%d 回目", round).containsExactlyInAnyOrder(201, 409);
			}
		}
		finally {
			pool.shutdownNow();
		}
	}

	// ---- 道具 ----

	private long reservation(LocalDate on, String status) {
		MvcTestResult act = post("/api/activities", Map.of("heldOn", on.toString(), "startTime", "19:00", "endTime",
				"21:00", "category", "READING", "title", "架空の会", "content", ""));
		assertThat(act).hasStatus(201);
		long activityId = read(act).get("activity").get("id").asLong();
		long room = jdbc.sql("SELECT id FROM rooms WHERE name = '第 1 会議室'").query(Long.class).single();
		MvcTestResult r = post("/api/reservations", Map.of("activityId", activityId, "roomId", room, "reservedOn",
				on.toString(), "startTime", "19:00", "endTime", "21:00"));
		assertThat(r).hasStatus(201);
		long id = read(r).get("id").asLong();
		if (!"PENDING".equals(status)) {
			assertThat(put("/api/reservations/" + id + "/status", Map.of("status", "CONFIRMED", "version", 0)))
				.hasStatus(200);
			if ("CANCELLED".equals(status)) {
				assertThat(put("/api/reservations/" + id + "/status", Map.of("status", "CANCELLED", "version", 1)))
					.hasStatus(200);
			}
		}
		return id;
	}

	private long member() {
		MvcTestResult r = post("/api/members", Map.of("name", "架空 一郎", "joinedOn", "2025-01-01"));
		assertThat(r).hasStatus(201);
		return read(r).get("id").asLong();
	}

	private MvcTestResult postExpenseFor(Long reservationId, boolean confirm) {
		Map<String, Object> b = new HashMap<>();
		b.put("reservationId", reservationId);
		b.put("spentOn", today.plusDays(3).toString());
		b.put("category", "FACILITY");
		b.put("amount", 500);
		b.put("confirmDuplicate", confirm);
		return post("/api/expenses", b);
	}

	private Map<String, Object> update(int amount, int version) {
		return Map.of("spentOn", today.toString(), "category", "BOOK", "amount", amount, "memo", "", "version", version);
	}

	private JsonNode expense(LocalDate on, String category, int amount, String memo) {
		MvcTestResult r = postExpense(on, category, amount, memo);
		assertThat(r).hasStatus(201);
		return read(r);
	}

	private MvcTestResult postExpense(LocalDate on, String category, int amount, String memo) {
		Map<String, Object> b = new HashMap<>();
		b.put("spentOn", on.toString());
		b.put("category", category);
		b.put("amount", amount);
		b.put("memo", memo);
		return post("/api/expenses", b);
	}

	private JsonNode month(YearMonth m) {
		MvcTestResult r = mvc.get().uri("/api/expenses?month=" + m).exchange();
		assertThat(r).hasStatus(200);
		return read(r);
	}

	private JsonNode read(MvcTestResult r) {
		return json.readTree(r.getResponse().getContentAsByteArray());
	}

	private MvcTestResult post(String uri, Map<String, ?> b) {
		return mvc.post().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b)).exchange();
	}

	private MvcTestResult put(String uri, Map<String, ?> b) {
		return mvc.put().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b)).exchange();
	}

}
