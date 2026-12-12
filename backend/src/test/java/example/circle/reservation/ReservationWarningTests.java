package example.circle.reservation;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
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

/**
 * 予約の警告の判定のテスト（要件定義書 R-5、決定事項 D-45〜D-48、#74）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class ReservationWarningTests {

	@Autowired
	MockMvcTester mvc;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	JsonMapper json;

	LocalDate day;

	long small; // 小会議室（6 名）

	long room1; // 第 1 会議室（10 名）

	long room2; // 第 2 会議室（20 名）

	@BeforeEach
	void clean() {
		removeAll();
		day = LocalDate.now(TimeConfig.ZONE).plusDays(7);
		small = roomId("小会議室");
		room1 = roomId("第 1 会議室");
		room2 = roomId("第 2 会議室");
	}

	@AfterEach
	void removeAll() {
		jdbc.sql("DELETE FROM reservations").update();
		jdbc.sql("DELETE FROM closed_days").update();
		jdbc.sql("DELETE FROM fee_payments").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
	}

	@Test
	void 何もぶつからなければ警告は空() {
		long a = activity();
		JsonNode created = body(create(a, room1, "10:00", "12:00"), 201);
		assertThat(types(created.get("warnings"))).isEmpty();
		assertThat(check(a, room1, "10:00", "12:00", created.get("id").asLong())).isEmpty();
	}

	@Test
	void 他団体の予約と重なると警告し_保存は断る_ぴったり接するのは数えない() {
		long a = activity();
		other(room1, "10:00", "12:00", "架空の団体");
		long b = activity();
		assertThat(check(b, room1, "12:00", "14:00", null)).isEmpty(); // 他団体の終了 = 開始
		assertThat(check(b, room1, "08:00", "10:00", null)).isEmpty(); // 他団体の開始 = 終了
		assertThat(check(b, room2, "10:00", "12:00", null)).isEmpty(); // 別の部屋
		assertThat(check(b, room1, "10:15", "10:30", null)).hasSize(1); // 中に入る
		assertThat(check(b, room1, "09:00", "13:00", null)).hasSize(1); // 外を覆う

		assertThat(check(a, room1, "11:00", "13:00", null).get(0).get("message").asString()).contains("架空の団体");
		JsonNode refused = body(create(a, room1, "11:00", "13:00"), 400); // D-70: 1 つの部屋の同じ時間は 1 組だけ
		assertThat(refused.toString()).contains("startTime", "架空の団体");
		assertThat(count("SELECT count(*) FROM reservations WHERE owner = 'OWN'")).isZero();
		body(create(a, room1, "12:00", "14:00"), 201); // 接するだけなら作れる
	}

	@Test
	void 自分たちの予約どうしも重ねられず_直しても重ねられない_キャンセルした時間は使える() {
		long a = activity();
		long b = activity();
		long first = body(create(a, room1, "10:00", "12:00"), 201).get("id").asLong();
		body(create(b, room1, "11:00", "13:00"), 400);
		long second = body(create(b, room1, "14:00", "16:00"), 201).get("id").asLong();
		body(put("/api/reservations/" + second, Map.of("roomId", room1, "reservedOn", day.toString(), "startTime", "11:00",
				"endTime", "13:00", "version", 0)), 400);
		assertThat(count("SELECT count(*) FROM reservations WHERE start_time = '14:00' AND version = 0")).isEqualTo(1);
		body(status(first, "CANCELLED", 0), 200);
		body(put("/api/reservations/" + second, Map.of("roomId", room1, "reservedOn", day.toString(), "startTime", "11:00",
				"endTime", "13:00", "version", 0)), 200);
	}

	@Test
	void 他団体の記録も_自分たちや別の団体の予約と重ねられない_自分自身は直せる() {
		long a = activity();
		body(create(a, room1, "10:00", "12:00"), 201);
		body(post("/api/other-reservations", otherBody("11:00", "13:00")), 400);
		long id = body(post("/api/other-reservations", otherBody("12:00", "14:00")), 201).get("id").asLong();
		body(post("/api/other-reservations", otherBody("13:00", "15:00")), 400);

		Map<String, Object> move = new HashMap<>(otherBody("12:00", "13:00"));
		move.put("version", 0);
		body(put("/api/other-reservations/" + id, move), 200);
		Map<String, Object> onOwn = new HashMap<>(otherBody("11:00", "13:00"));
		onOwn.put("version", 1);
		body(put("/api/other-reservations/" + id, onOwn), 400);
		assertThat(count("SELECT count(*) FROM reservations WHERE owner = 'OTHER'")).isEqualTo(1);
	}

	@Test
	void 前からある重なりは_確定にできないが_キャンセルはできる() {
		long a = activity();
		long id = body(create(a, room1, "10:00", "12:00"), 201).get("id").asLong();
		other(room1, "11:00", "13:00", "架空の団体"); // 禁止する前の記録の代わりに、DB へ直接入れる
		body(status(id, "CONFIRMED", 0), 409);
		body(status(id, "CANCELLED", 0), 200);
	}

	@Test
	void 前からある重なりの他団体の記録も_団体名だけなら直せる_時間を重なる形に変えるのは断る() {
		body(create(activity(), room1, "10:00", "12:00"), 201);
		other(room1, "11:00", "13:00", "架空の団体"); // 禁止する前の記録の代わりに、DB へ直接入れる
		long id = count("SELECT id FROM reservations WHERE owner = 'OTHER'");

		Map<String, Object> rename = new HashMap<>(otherBody("11:00", "13:00"));
		rename.put("label", "架空の団体（名前を直した）");
		rename.put("version", 0);
		body(put("/api/other-reservations/" + id, rename), 200);
		Map<String, Object> move = new HashMap<>(otherBody("11:00", "14:00"));
		move.put("version", 1);
		body(put("/api/other-reservations/" + id, move), 400);
	}

	@Test
	void 同じ時間への予約が同時に届いても_通るのは1つ() throws Exception {
		try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
			for (int round = 0; round < 5; round++) {
				jdbc.sql("DELETE FROM reservations").update();
				long a = activity();
				long b = activity();
				var start = new java.util.concurrent.CountDownLatch(1);
				var results = new java.util.ArrayList<java.util.concurrent.Future<Integer>>();
				for (long activityId : List.of(a, b)) {
					results.add(pool.submit(() -> {
						start.await();
						return create(activityId, room1, "10:00", "12:00").getResponse().getStatus();
					}));
				}
				start.countDown();
				assertThat(List.of(results.get(0).get(), results.get(1).get())).containsExactlyInAnyOrder(201, 400);
			}
		}
	}

	private Map<String, Object> otherBody(String start, String end) {
		return Map.of("roomId", room1, "reservedOn", day.toString(), "startTime", start, "endTime", end, "label", "架空の団体");
	}

	@Test
	void 自分たちの別の予約と重なると警告し_キャンセルと不可と自分自身は数えない() {
		long a = activity();
		long b = activity();
		JsonNode first = body(create(a, room1, "10:00", "12:00"), 201);
		long firstId = first.get("id").asLong();

		assertThat(types(check(b, room1, "11:00", "13:00", null))).containsExactly("OWN_OVERLAP");
		assertThat(check(b, room1, "12:00", "14:00", null)).isEmpty(); // ぴったり接する
		assertThat(check(a, room1, "10:00", "12:00", firstId)).isEmpty(); // 直す時、自分自身は数えない

		body(status(firstId, "CONFIRMED", 0), 200);
		assertThat(types(check(b, room1, "11:00", "13:00", null))).containsExactly("OWN_OVERLAP"); // 確定も数える

		body(status(firstId, "CANCELLED", 1), 200);
		assertThat(check(b, room1, "11:00", "13:00", null)).isEmpty(); // キャンセルは数えない
	}

	@Test
	void 不可の予約も重なりに数えない() {
		long a = activity();
		long b = activity();
		long id = body(create(a, room1, "10:00", "12:00"), 201).get("id").asLong();
		body(status(id, "REJECTED", 0), 200);
		assertThat(check(b, room1, "11:00", "13:00", null)).isEmpty();
	}

	@Test
	void 利用不可日は_全部の部屋なら4つすべてに_1つの部屋ならその部屋だけに当たる() {
		long a = activity();
		closed(null, "架空の点検");
		for (long room : List.of(small, room1, room2, roomId("多目的室"))) {
			List<String> t = types(check(a, room, "10:00", "12:00", null));
			assertThat(t).containsExactly("CLOSED_DAY");
		}
		assertThat(check(a, room1, "10:00", "12:00", null).get(0).get("message").asString()).contains("架空の点検");

		jdbc.sql("DELETE FROM closed_days").update();
		closed(room1, "");
		assertThat(types(check(a, room1, "10:00", "12:00", null))).containsExactly("CLOSED_DAY");
		assertThat(check(a, room2, "10:00", "12:00", null)).isEmpty();
		assertThat(check(a, room1, "10:00", "12:00", null).get(0).get("message").asString()).doesNotContain("（");
		// 別の日は当たらない
		assertThat(types(checkAll(a, room1, day.plusDays(1), "10:00", "12:00", null))).isEmpty();
	}

	@Test
	void 部屋が出席予定より小さいと警告する_欠席は数えず_同数は警告しない() {
		for (int i = 0; i < 7; i++) {
			jdbc.sql("INSERT INTO members (name, joined_on) VALUES (:n, :d)").param("n", "架空 " + i).param("d", day).update();
		}
		long a = activity(); // 在籍 7 人が出席予定
		assertThat(types(check(a, small, "10:00", "12:00", null))).containsExactly("TOO_SMALL"); // 6 人の部屋
		assertThat(check(a, room1, "10:00", "12:00", null)).isEmpty();

		jdbc.sql("UPDATE attendances SET absent = true WHERE id = (SELECT min(id) FROM attendances WHERE activity_id = :a)")
			.param("a", a)
			.update();
		assertThat(check(a, small, "10:00", "12:00", null)).isEmpty(); // 6 人 = 収容 6 人
	}

	@Test
	void 出席予定が0人なら部屋が小さい警告は出ない() {
		long a = activity();
		assertThat(check(a, small, "10:00", "12:00", null)).isEmpty();
	}

	@Test
	void 複数が同時に当たれば_全部の警告が順に付く() {
		long a = activity();
		closed(null, "");
		long b = activity();
		body(create(b, room1, "11:00", "13:00"), 201);
		other(room1, "10:00", "12:00", ""); // 重なりは保存で断るので、前からある記録の代わりに直接入れる
		assertThat(types(check(a, room1, "11:30", "12:30", null)))
			.containsExactly("CLOSED_DAY", "OTHER_OVERLAP", "OWN_OVERLAP");
	}

	@Test
	void 月の一覧と活動ごとの一覧にも警告が付き_不可とキャンセルは空() {
		long a = activity();
		long id = body(create(a, room1, "11:00", "13:00"), 201).get("id").asLong();
		other(room1, "10:00", "12:00", "架空の団体");
		String month = day.toString().substring(0, 7);
		JsonNode list = body(mvc.get().uri("/api/reservations?month=" + month).exchange(), 200);
		assertThat(types(list.get(0).get("warnings"))).containsExactly("OTHER_OVERLAP");
		JsonNode byActivity = body(mvc.get().uri("/api/activities/" + a + "/reservations").exchange(), 200);
		assertThat(types(byActivity.get(0).get("warnings"))).containsExactly("OTHER_OVERLAP");

		JsonNode cancelled = body(status(id, "CANCELLED", 0), 200);
		assertThat(cancelled.get("warnings")).isEmpty();
	}

	@Test
	void 直した結果にも警告が付く() {
		long a = activity();
		closed(room2, "");
		JsonNode created = body(create(a, room1, "14:00", "16:00"), 201);
		assertThat(types(created.get("warnings"))).isEmpty();
		JsonNode updated = body(put("/api/reservations/" + created.get("id").asLong(), Map.of("roomId", room2,
				"reservedOn", day.toString(), "startTime", "11:00", "endTime", "13:00", "version", 0)), 200);
		assertThat(types(updated.get("warnings"))).containsExactly("CLOSED_DAY"); // 利用不可日は、警告のまま（保存できる）
	}

	@Test
	void 活動の日付や時刻と予約がずれていると知らせる_そろっていれば出ない_予約は自動で変えない() {
		long a = activity(); // 活動は day の 19:00〜21:00
		assertThat(checkAll(a, room1, day, "19:00", "21:00", null)).isEmpty();
		assertThat(typesAll(checkAll(a, room1, day, "19:15", "21:00", null))).containsExactly("SCHEDULE_MISMATCH");
		assertThat(typesAll(checkAll(a, room1, day, "19:00", "20:45", null))).containsExactly("SCHEDULE_MISMATCH");
		JsonNode otherDay = checkAll(a, room1, day.plusDays(1), "19:00", "21:00", null);
		assertThat(typesAll(otherDay)).containsExactly("SCHEDULE_MISMATCH");
		assertThat(otherDay.get(0).get("message").asString()).contains("活動: " + day.toString().substring(5).replace('-', '/') + " 19:00〜21:00");

		long id = body(create(a, room1, "19:00", "21:00"), 201).get("id").asLong();
		assertThat(body(mvc.get().uri("/api/activities/" + a + "/reservations").exchange(), 200).get(0).get("warnings"))
			.isEmpty();

		// 活動の日付と時刻を変えると、予約はそのままで、ずれが知らされる
		JsonNode act = body(mvc.get().uri("/api/activities/" + a).exchange(), 200).get("activity");
		assertThat(put("/api/activities/" + a, Map.of("heldOn", day.plusDays(1).toString(), "startTime", "10:00", "endTime",
				"12:00", "category", "READING", "title", "架空の読書会", "content", "", "version", act.get("version").asInt())))
			.hasStatus(200);
		JsonNode r = body(mvc.get().uri("/api/activities/" + a + "/reservations").exchange(), 200).get(0);
		assertThat(typesAll(r.get("warnings"))).containsExactly("SCHEDULE_MISMATCH");
		assertThat(r.get("reservedOn").asString()).isEqualTo(day.toString());
		assertThat(r.get("startTime").asString()).startsWith("19:00");

		// キャンセルした予約は比べない
		body(status(id, "CANCELLED", 0), 200);
		assertThat(body(mvc.get().uri("/api/activities/" + a + "/reservations").exchange(), 200).get(0).get("warnings"))
			.isEmpty();
	}

	@Test
	void 問い合わせは何も保存せず_入力の間違い_無い活動_無い部屋は断る() {
		long a = activity();
		check(a, room1, "10:00", "12:00", null);
		assertThat(count("SELECT count(*) FROM reservations")).isZero();
		assertThat(post("/api/reservations/check", checkBody(a, room1, day, "10:10", "12:00", null))).hasStatus(400);
		assertThat(post("/api/reservations/check", checkBody(a, room1, day, "12:00", "10:00", null))).hasStatus(400);
		assertThat(post("/api/reservations/check", checkBody(a, 999999L, day, "10:00", "12:00", null))).hasStatus(400);
		assertThat(post("/api/reservations/check", checkBody(999999L, room1, day, "10:00", "12:00", null))).hasStatus(404);
		jdbc.sql("UPDATE activities SET cancelled = true WHERE id = :id").param("id", a).update();
		assertThat(post("/api/reservations/check", checkBody(a, room1, day, "10:00", "12:00", null))).hasStatus(409); // 中止の活動
		assertThat(post("/api/reservations/check", Map.of("activityId", a))).hasStatus(400);
	}

	// ---- 補助 ----

	/** 警告の種類。活動とのずれ（SCHEDULE_MISMATCH）は、専用のテストで見るので、ここでは除く */
	private List<String> types(JsonNode warnings) {
		return typesAll(warnings).stream().filter(t -> !t.equals("SCHEDULE_MISMATCH")).toList();
	}

	private List<String> typesAll(JsonNode warnings) {
		List<String> list = new java.util.ArrayList<>();
		warnings.forEach(w -> list.add(w.get("type").asString()));
		return list;
	}

	/** 問い合わせ。活動とのずれ以外の警告だけを返す */
	private JsonNode check(long activityId, long roomId, String start, String end, Long excludeId) {
		JsonNode all = checkAll(activityId, roomId, day, start, end, excludeId);
		tools.jackson.databind.node.ArrayNode kept = json.createArrayNode();
		all.forEach(w -> {
			if (!w.get("type").asString().equals("SCHEDULE_MISMATCH")) {
				kept.add(w);
			}
		});
		return kept;
	}

	private JsonNode checkAll(long activityId, long roomId, LocalDate on, String start, String end, Long excludeId) {
		return body(post("/api/reservations/check", checkBody(activityId, roomId, on, start, end, excludeId)), 200);
	}

	private Map<String, Object> checkBody(long activityId, long roomId, LocalDate on, String start, String end,
			Long excludeId) {
		Map<String, Object> m = new HashMap<>();
		m.put("activityId", activityId);
		m.put("roomId", roomId);
		m.put("reservedOn", on.toString());
		m.put("startTime", start);
		m.put("endTime", end);
		m.put("excludeId", excludeId);
		return m;
	}

	private MvcTestResult create(long activityId, long roomId, String start, String end) {
		return post("/api/reservations", Map.of("activityId", activityId, "roomId", roomId, "reservedOn", day.toString(),
				"startTime", start, "endTime", end));
	}

	private MvcTestResult status(long id, String status, int version) {
		return put("/api/reservations/" + id + "/status", Map.of("status", status, "version", version));
	}

	private void other(long roomId, String start, String end, String label) {
		jdbc.sql("""
				INSERT INTO reservations (room_id, owner, reserved_on, start_time, end_time, label)
				VALUES (:r, 'OTHER', :d, :s::time, :e::time, :l)
				""")
			.param("r", roomId)
			.param("d", day)
			.param("s", start)
			.param("e", end)
			.param("l", label)
			.update();
	}

	private void closed(Long roomId, String reason) {
		jdbc.sql("INSERT INTO closed_days (room_id, closed_on, reason) VALUES (:r, :d, :why)")
			.param("r", roomId)
			.param("d", day)
			.param("why", reason)
			.update();
	}

	private long roomId(String name) {
		return jdbc.sql("SELECT id FROM rooms WHERE name = :n").param("n", name).query(Long.class).single();
	}

	private long activity() {
		Map<String, Object> b = Map.of("heldOn", day.toString(), "startTime", "19:00", "endTime", "21:00", "category",
				"READING", "title", "架空の読書会", "content", "");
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
