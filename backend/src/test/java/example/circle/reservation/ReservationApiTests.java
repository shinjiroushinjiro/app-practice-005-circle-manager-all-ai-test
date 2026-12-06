package example.circle.reservation;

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

/**
 * 自分たちの予約の API のテスト（要件定義書 2.7・4.3・5.2、決定事項 D-7・D-39〜D-42、#68）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class ReservationApiTests {

	@Autowired
	MockMvcTester mvc;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	JsonMapper json;

	LocalDate today;

	long room1; // 第 1 会議室（10 名・500 円）

	@BeforeEach
	void clean() {
		jdbc.sql("DELETE FROM expenses").update();
		jdbc.sql("DELETE FROM reservations").update();
		jdbc.sql("DELETE FROM fee_payments").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
		today = LocalDate.now(TimeConfig.ZONE);
		room1 = jdbc.sql("SELECT id FROM rooms WHERE name = '第 1 会議室'").query(Long.class).single();
	}

	/** 予約があると活動は消せない（D-42）ので、ほかのテストの後片付けのために、予約を残さない */
	@AfterEach
	void removeReservations() {
		jdbc.sql("DELETE FROM expenses").update();
		jdbc.sql("DELETE FROM reservations").update();
	}

	@Test
	void 予約の返事に_その予約から入れた経費の数が付き_キャンセルしても経費は残る() {
		long a = activity(today.plusDays(7));
		long id = body(create(a, room1, today.plusDays(7), "19:00", "21:00"), 201).get("id").asLong();
		assertThat(body(status(id, "CONFIRMED", 0), 200).get("expenseCount").asInt()).isZero();

		Map<String, Object> expense = Map.of("reservationId", id, "spentOn", today.plusDays(7).toString(),
				"category", "FACILITY", "amount", 500);
		assertThat(post("/api/expenses", expense)).hasStatus(201);
		assertThat(post("/api/expenses", Map.of("spentOn", today.toString(), "category", "OTHER", "amount", 100)))
			.hasStatus(201); // 予約と関係ない経費は数えない

		JsonNode listed = body(mvc.get().uri("/api/activities/" + a + "/reservations").exchange(), 200);
		assertThat(listed.get(0).get("expenseCount").asInt()).isEqualTo(1);
		assertThat(body(status(id, "CANCELLED", 1), 200).get("expenseCount").asInt()).isEqualTo(1);
		assertThat(count("SELECT count(*) FROM expenses")).isEqualTo(2); // 経費は自動では消えない
	}

	// ---- 部屋（R-1） ----

	@Test
	void 部屋は4つで_収容人数と2時間の料金を持つ() {
		MvcTestResult r = mvc.get().uri("/api/rooms").exchange();
		assertThat(r).hasStatus(200);
		JsonNode rooms = body(r);
		assertThat(rooms).hasSize(4);
		assertThat(rooms.get(0).get("name").asString()).isEqualTo("小会議室");
		assertThat(rooms.get(0).get("capacity").asInt()).isEqualTo(6);
		assertThat(rooms.get(0).get("feePer2h").asInt()).isEqualTo(300);
		assertThat(rooms.get(3).get("name").asString()).isEqualTo("多目的室");
		assertThat(rooms.get(3).get("feePer2h").asInt()).isEqualTo(1200);
	}

	// ---- 登録・料金（R-2・D-7・D-39） ----

	@Test
	void 登録すると申請中で始まり_料金は2時間ごとに切り上げて保存される() {
		long a = activity(today.plusDays(7));
		assertThat(feeOf(a, room1, "19:00", "21:00")).isEqualTo(500); // 2 時間
		cancelNewest();
		assertThat(feeOf(a, room1, "19:00", "22:00")).isEqualTo(1000); // 3 時間 → 4 時間分
		cancelNewest();
		assertThat(feeOf(a, room1, "19:00", "19:15")).isEqualTo(500); // 15 分 → 2 時間分
		cancelNewest();
		assertThat(feeOf(a, room1, "10:00", "14:00")).isEqualTo(1000); // ちょうど 4 時間
		JsonNode r = body(create(a, room1, today.plusDays(8), "09:00", "10:00"), 409); // 有効な予約がもうある
		assertThat(r.get("code").asString()).isEqualTo("RULE");
	}

	@Test
	void 登録した内容が返り_月の一覧と活動ごとの一覧にも出る() {
		long a = activity(today.plusDays(7));
		JsonNode created = body(create(a, room1, today.plusDays(7), "19:00", "21:00"), 201);
		assertThat(created.get("status").asString()).isEqualTo("PENDING");
		assertThat(created.get("roomName").asString()).isEqualTo("第 1 会議室");
		assertThat(created.get("activityTitle").asString()).isEqualTo("架空の読書会");
		assertThat(created.get("version").asInt()).isZero();

		String month = today.plusDays(7).toString().substring(0, 7);
		assertThat(body(mvc.get().uri("/api/reservations?month=" + month).exchange(), 200)).hasSize(1);
		assertThat(body(mvc.get().uri("/api/activities/" + a + "/reservations").exchange(), 200)).hasSize(1);
		assertThat(body(mvc.get().uri("/api/reservations?month=2000-01").exchange(), 200)).isEmpty();
	}

	@Test
	void 月の一覧は_日付と開始時刻の順で_その月の予約だけ() {
		long a = activity(today.plusDays(7));
		long b = activity(today.plusDays(9));
		LocalDate day = today.plusDays(7);
		body(create(b, room1, day, "19:00", "21:00"), 201);
		body(create(a, room1, day, "10:00", "12:00"), 201);
		JsonNode list = body(mvc.get().uri("/api/reservations?month=" + day.toString().substring(0, 7)).exchange(), 200);
		assertThat(list.get(0).get("startTime").asString()).startsWith("10:00");
		assertThat(list.get(1).get("startTime").asString()).startsWith("19:00");
	}

	@Test
	void 入力の間違いは断る_時刻の刻み_終了が開始以前_部屋が無い_必須の欠け() {
		long a = activity(today.plusDays(7));
		assertThat(create(a, room1, today.plusDays(7), "19:10", "21:00")).hasStatus(400);
		assertThat(create(a, room1, today.plusDays(7), "19:00", "21:10")).hasStatus(400);
		MvcTestResult reversed = create(a, room1, today.plusDays(7), "21:00", "19:00");
		assertThat(reversed).hasStatus(400);
		assertThat(body(reversed).get("fieldErrors").get("endTime").asString()).isEqualTo("終了は、開始より後にしてください");
		assertThat(create(a, room1, today.plusDays(7), "19:00", "19:00")).hasStatus(400);
		assertThat(create(a, 999999L, today.plusDays(7), "19:00", "21:00")).hasStatus(400);
		MvcTestResult missing = post("/api/reservations", Map.of("activityId", a));
		assertThat(missing).hasStatus(400);
		assertThat(count("SELECT count(*) FROM reservations")).isZero();
	}

	@Test
	void 無い活動は見つからない_中止の活動には作れない() {
		assertThat(create(999999L, room1, today.plusDays(7), "19:00", "21:00")).hasStatus(404);
		long a = activity(today.plusDays(7));
		assertThat(put("/api/activities/" + a + "/cancelled", Map.of("cancelled", true, "version", 0))).hasStatus(200);
		MvcTestResult r = create(a, room1, today.plusDays(7), "19:00", "21:00");
		assertThat(r).hasStatus(409);
		assertThat(body(r).get("message").asString()).startsWith("中止の活動には");
		assertThat(mvc.get().uri("/api/activities/999999/reservations").exchange()).hasStatus(404);
	}

	// ---- 有効な予約は 1 つまで（R-6・D-41） ----

	@Test
	void 不可やキャンセルの後は_同じ活動に別の部屋の予約を作れる() {
		long a = activity(today.plusDays(7));
		JsonNode first = body(create(a, room1, today.plusDays(7), "19:00", "21:00"), 201);
		assertThat(create(a, room1, today.plusDays(7), "19:00", "21:00")).hasStatus(409);

		body(status(first.get("id").asLong(), "REJECTED", 0), 200);
		long other = jdbc.sql("SELECT id FROM rooms WHERE name = '第 2 会議室'").query(Long.class).single();
		JsonNode second = body(create(a, other, today.plusDays(7), "19:00", "21:00"), 201);
		assertThat(second.get("fee").asInt()).isEqualTo(800);
		assertThat(create(a, room1, today.plusDays(7), "19:00", "21:00")).hasStatus(409);

		body(status(second.get("id").asLong(), "CANCELLED", 0), 200);
		body(create(a, room1, today.plusDays(7), "19:00", "21:00"), 201);
		assertThat(count("SELECT count(*) FROM reservations WHERE activity_id = " + a)).isEqualTo(3);
	}

	@Test
	void 二つの画面が同時に作っても_片方だけ通り_もう片方は断られる() throws Exception {
		long a = activity(today.plusDays(7));
		ExecutorService pool = Executors.newFixedThreadPool(2);
		try {
			CountDownLatch go = new CountDownLatch(1);
			Callable<Integer> write = () -> {
				go.await();
				return create(a, room1, today.plusDays(7), "19:00", "21:00").getResponse().getStatus();
			};
			Future<Integer> one = pool.submit(write);
			Future<Integer> two = pool.submit(write);
			go.countDown();
			assertThat(List.of(one.get(10, TimeUnit.SECONDS), two.get(10, TimeUnit.SECONDS)))
				.containsExactlyInAnyOrder(201, 409);
		}
		finally {
			pool.shutdownNow();
		}
		assertThat(count("SELECT count(*) FROM reservations WHERE activity_id = " + a)).isEqualTo(1);
	}

	// ---- 直す（D-40） ----

	@Test
	void 申請中も確定も直せて_料金は計算し直され_版が上がる() {
		long a = activity(today.plusDays(7));
		JsonNode r = body(create(a, room1, today.plusDays(7), "19:00", "21:00"), 201);
		long id = r.get("id").asLong();
		long big = jdbc.sql("SELECT id FROM rooms WHERE name = '多目的室'").query(Long.class).single();

		JsonNode edited = body(update(id, big, today.plusDays(8), "18:00", "21:00", 0), 200);
		assertThat(edited.get("roomName").asString()).isEqualTo("多目的室");
		assertThat(edited.get("fee").asInt()).isEqualTo(2400); // 3 時間 → 4 時間分 × 1,200 円
		assertThat(edited.get("status").asString()).isEqualTo("PENDING");
		assertThat(edited.get("version").asInt()).isEqualTo(1);

		body(status(id, "CONFIRMED", 1), 200);
		JsonNode again = body(update(id, room1, today.plusDays(8), "18:00", "20:00", 2), 200);
		assertThat(again.get("status").asString()).isEqualTo("CONFIRMED"); // 直しても状態は変わらない
		assertThat(again.get("fee").asInt()).isEqualTo(500);
	}

	@Test
	void 古い版で直す_消えた予約を直す_不可やキャンセルを直す_は断る() {
		long a = activity(today.plusDays(7));
		long id = body(create(a, room1, today.plusDays(7), "19:00", "21:00"), 201).get("id").asLong();
		body(update(id, room1, today.plusDays(7), "20:00", "22:00", 0), 200);
		MvcTestResult stale = update(id, room1, today.plusDays(7), "10:00", "12:00", 0);
		assertThat(stale).hasStatus(409);
		assertThat(body(stale).get("code").asString()).isEqualTo("STALE");
		assertThat(update(id, room1, today.plusDays(7), "19:10", "21:00", 1)).hasStatus(400);
		assertThat(update(999999L, room1, today.plusDays(7), "19:00", "21:00", 0)).hasStatus(404);

		body(status(id, "REJECTED", 1), 200);
		MvcTestResult closed = update(id, room1, today.plusDays(7), "19:00", "21:00", 2);
		assertThat(closed).hasStatus(409);
		assertThat(body(closed).get("code").asString()).isEqualTo("RULE");
	}

	// ---- 状態（D-40） ----

	@Test
	void 状態は_申請中から3つへ_確定からキャンセルへだけ変えられ_戻せない() {
		long a1 = activity(today.plusDays(7));
		long a2 = activity(today.plusDays(8));
		long a3 = activity(today.plusDays(9));
		long confirmed = body(create(a1, room1, today.plusDays(7), "19:00", "21:00"), 201).get("id").asLong();
		long rejected = body(create(a2, room1, today.plusDays(8), "19:00", "21:00"), 201).get("id").asLong();
		long cancelled = body(create(a3, room1, today.plusDays(9), "19:00", "21:00"), 201).get("id").asLong();

		body(status(confirmed, "CONFIRMED", 0), 200);
		body(status(rejected, "REJECTED", 0), 200);
		body(status(cancelled, "CANCELLED", 0), 200);

		assertThat(status(confirmed, "PENDING", 1)).hasStatus(409);
		assertThat(status(confirmed, "REJECTED", 1)).hasStatus(409);
		assertThat(status(rejected, "CONFIRMED", 1)).hasStatus(409);
		assertThat(status(rejected, "PENDING", 1)).hasStatus(409);
		assertThat(status(cancelled, "CONFIRMED", 1)).hasStatus(409);
		body(status(confirmed, "CANCELLED", 1), 200);
		assertThat(statusOf(confirmed)).isEqualTo("CANCELLED");
		assertThat(statusOf(rejected)).isEqualTo("REJECTED");
	}

	@Test
	void 状態を変える時に_古い版_消えた予約_知らない状態は断る() {
		long a = activity(today.plusDays(7));
		long id = body(create(a, room1, today.plusDays(7), "19:00", "21:00"), 201).get("id").asLong();
		body(status(id, "CONFIRMED", 0), 200);
		MvcTestResult stale = status(id, "CANCELLED", 0); // 他の画面が先に確定にした
		assertThat(stale).hasStatus(409);
		assertThat(body(stale).get("code").asString()).isEqualTo("STALE");
		assertThat(status(999999L, "CONFIRMED", 0)).hasStatus(404);
		assertThat(post("/api/reservations/" + id + "/status", Map.of("status", "CONFIRMED", "version", 1)))
			.hasStatus(405);
		MvcTestResult unknown = put("/api/reservations/" + id + "/status", Map.of("status", "NOPE", "version", 1));
		assertThat(unknown).hasStatus(400);
		assertThat(statusOf(id)).isEqualTo("CONFIRMED");
	}

	// ---- 活動を消す（4.3・D-42） ----

	@Test
	void 予約がある活動は消せない_状態を問わず_予約は残る() {
		long a = activity(today.plusDays(7));
		long id = body(create(a, room1, today.plusDays(7), "19:00", "21:00"), 201).get("id").asLong();
		MvcTestResult refused = mvc.delete().uri("/api/activities/" + a + "?version=0").exchange();
		assertThat(refused).hasStatus(409);
		assertThat(body(refused).get("message").asString()).isEqualTo("予約があるので消せません。中止にしてください");

		body(status(id, "CANCELLED", 0), 200);
		assertThat(mvc.delete().uri("/api/activities/" + a + "?version=0").exchange()).hasStatus(409);
		assertThat(count("SELECT count(*) FROM activities WHERE id = " + a)).isEqualTo(1);
		assertThat(count("SELECT count(*) FROM reservations WHERE id = " + id)).isEqualTo(1);

		long free = activity(today.plusDays(10));
		assertThat(mvc.delete().uri("/api/activities/" + free + "?version=0").exchange()).hasStatus(204);
	}

	// ---- 補助 ----

	private int feeOf(long activityId, long roomId, String start, String end) {
		return body(create(activityId, roomId, today.plusDays(7), start, end), 201).get("fee").asInt();
	}

	/** 同じ活動で作り直せるよう、一番新しい予約をキャンセルにする */
	private void cancelNewest() {
		Map<String, Object> row = jdbc.sql("SELECT id, version FROM reservations ORDER BY id DESC LIMIT 1")
			.query((rs, n) -> Map.<String, Object>of("id", rs.getLong("id"), "version", rs.getInt("version")))
			.single();
		body(status((Long) row.get("id"), "CANCELLED", (Integer) row.get("version")), 200);
	}

	private String statusOf(long id) {
		return jdbc.sql("SELECT status FROM reservations WHERE id = :id").param("id", id).query(String.class).single();
	}

	private MvcTestResult create(long activityId, long roomId, LocalDate on, String start, String end) {
		Map<String, Object> m = new HashMap<>();
		m.put("activityId", activityId);
		m.put("roomId", roomId);
		m.put("reservedOn", on.toString());
		m.put("startTime", start);
		m.put("endTime", end);
		return post("/api/reservations", m);
	}

	private MvcTestResult update(long id, long roomId, LocalDate on, String start, String end, int version) {
		Map<String, Object> m = new HashMap<>();
		m.put("roomId", roomId);
		m.put("reservedOn", on.toString());
		m.put("startTime", start);
		m.put("endTime", end);
		m.put("version", version);
		return put("/api/reservations/" + id, m);
	}

	private MvcTestResult status(long id, String status, int version) {
		return put("/api/reservations/" + id + "/status", Map.of("status", status, "version", version));
	}

	private long activity(LocalDate heldOn) {
		Map<String, Object> b = Map.of("heldOn", heldOn.toString(), "startTime", "19:00", "endTime", "21:00",
				"category", "READING", "title", "架空の読書会", "content", "");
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
