package example.circle.reservation;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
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

/**
 * 他団体の予約と施設の利用不可日の API のテスト（要件定義書 2.7、決定事項 D-43・D-44、#72）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class VenueRecordApiTests {

	@Autowired
	MockMvcTester mvc;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	JsonMapper json;

	LocalDate today;

	long room1;

	long room2;

	@BeforeEach
	void clean() {
		clear();
		today = LocalDate.now(TimeConfig.ZONE);
		room1 = jdbc.sql("SELECT id FROM rooms WHERE name = '第 1 会議室'").query(Long.class).single();
		room2 = jdbc.sql("SELECT id FROM rooms WHERE name = '第 2 会議室'").query(Long.class).single();
	}

	@AfterEach
	void clear() {
		jdbc.sql("DELETE FROM reservations").update();
		jdbc.sql("DELETE FROM closed_days").update();
	}

	// ---- 他団体の予約（R-3） ----

	@Test
	void 他団体の予約を登録すると月の一覧に出て_団体名は前後の空白が取れ_空なら無しになる() {
		JsonNode a = body(postOther(room1, today, "10:00", "12:00", "  架空の囲碁クラブ "), 201);
		assertThat(a.get("label").asString()).isEqualTo("架空の囲碁クラブ");
		assertThat(a.get("roomName").asString()).isEqualTo("第 1 会議室");
		JsonNode b = body(postOther(room2, today, "09:00", "10:00", "   "), 201);
		assertThat(b.get("label").isNull()).isTrue();

		JsonNode list = body(mvc.get().uri("/api/other-reservations").queryParam("month", today.toString().substring(0, 7)).exchange(), 200);
		assertThat(list).hasSize(2);
		assertThat(list.get(0).get("startTime").asString()).startsWith("09:00"); // 時刻の順
	}

	@Test
	void 他団体の予約は_時刻の決まりと部屋と長さを確かめる() {
		assertThat(body(postOther(room1, today, "10:10", "12:00", null), 400).get("fieldErrors").get("startTime").asString())
			.isEqualTo("時刻は 15 分ごとにしてください");
		assertThat(body(postOther(room1, today, "12:00", "10:00", null), 400).get("fieldErrors").get("endTime").asString())
			.isEqualTo("終了は、開始より後にしてください");
		assertThat(body(postOther(999_999L, today, "10:00", "12:00", null), 400).get("fieldErrors").get("roomId").asString())
			.isEqualTo("部屋を選び直してください");
		assertThat(body(postOther(room1, today, "10:00", "12:00", "あ".repeat(31)), 400).get("fieldErrors").get("label").asString())
			.isEqualTo("団体名・メモは 30 文字までにしてください");
		assertThat(count("SELECT count(*) FROM reservations")).isZero();
	}

	@Test
	void 団体名と理由の長さは_前後の空白を取った後の長さで数える() {
		// 30 文字 + 末尾の空白は入る（画面と同じ数え方）
		body(postOther(room1, today, "10:00", "12:00", "あ".repeat(30) + " "), 201);
		body(postClosed(null, today, "い".repeat(50) + "  "), 201);
		assertThat(body(postOther(room1, today, "10:00", "12:00", "あ".repeat(31) + " "), 400).get("fieldErrors").get("label").asString())
			.isEqualTo("団体名・メモは 30 文字までにしてください");
	}

	@Test
	void 他団体の予約は_同じ部屋と時間が重なると記録できない_接するのはよい_D70() {
		body(postOther(room1, today, "10:00", "12:00", "A"), 201);
		body(postOther(room1, today, "11:00", "13:00", "B"), 400);
		body(postOther(room1, today, "12:00", "13:00", "B"), 201);
		assertThat(count("SELECT count(*) FROM reservations WHERE owner = 'OTHER'")).isEqualTo(2);
	}

	@Test
	void 他団体の予約を直すと版が上がり_古い版と消えた後は断る() {
		JsonNode a = body(postOther(room1, today, "10:00", "12:00", "A"), 201);
		long id = a.get("id").asLong();
		JsonNode updated = body(putOther(id, room2, today, "13:00", "15:00", "B", a.get("version").asInt()), 200);
		assertThat(updated.get("roomName").asString()).isEqualTo("第 2 会議室");
		assertThat(updated.get("version").asInt()).isEqualTo(a.get("version").asInt() + 1);

		assertThat(body(putOther(id, room2, today, "13:00", "15:00", "B", a.get("version").asInt()), 409).get("code").asString())
			.isEqualTo("STALE");
		assertThat(mvc.delete().uri("/api/other-reservations/" + id).queryParam("version", "0").exchange()).hasStatus(409);
		assertThat(mvc.delete().uri("/api/other-reservations/" + id).queryParam("version", updated.get("version").asString()).exchange())
			.hasStatus(204);
		assertThat(body(putOther(id, room2, today, "13:00", "15:00", "B", 1), 404).get("code").asString()).isEqualTo("NOT_FOUND");
		assertThat(mvc.delete().uri("/api/other-reservations/" + id).queryParam("version", "1").exchange()).hasStatus(404);
	}

	@Test
	void 他団体の予約の窓口は_自分たちの予約を直したり消したりできない() {
		long activityId = activity();
		LocalDate tomorrow = today.plusDays(1); // 自分たちの予約は、明日以降だけ（D-72）
		JsonNode own = body(post("/api/reservations", Map.of("activityId", activityId, "roomId", room1, "reservedOn", tomorrow.toString(),
				"startTime", "19:00", "endTime", "21:00")), 201);
		long id = own.get("id").asLong();
		assertThat(mvc.delete().uri("/api/other-reservations/" + id).queryParam("version", "0").exchange()).hasStatus(404);
		assertThat(count("SELECT count(*) FROM reservations WHERE id = " + id)).isEqualTo(1);
		// 自分たちの予約の一覧に、他団体の予約は混ざらない
		body(postOther(room1, tomorrow, "10:00", "12:00", "A"), 201);
		JsonNode own2 = body(mvc.get().uri("/api/reservations").queryParam("month", tomorrow.toString().substring(0, 7)).exchange(), 200);
		assertThat(own2).hasSize(1);
	}

	// ---- 利用不可日（R-4） ----

	@Test
	void 利用不可日を登録すると_全部の部屋と1つの部屋の違いが一覧に出る() {
		JsonNode all = body(postClosed(null, today, "  年末の点検 "), 201);
		assertThat(all.get("roomId").isNull()).isTrue();
		assertThat(all.get("roomName").isNull()).isTrue();
		assertThat(all.get("reason").asString()).isEqualTo("年末の点検");
		JsonNode one = body(postClosed(room1, today, null), 201);
		assertThat(one.get("roomName").asString()).isEqualTo("第 1 会議室");
		assertThat(one.get("reason").isNull()).isTrue();

		JsonNode list = body(mvc.get().uri("/api/closed-days").queryParam("month", today.toString().substring(0, 7)).exchange(), 200);
		assertThat(list).hasSize(2);
		assertThat(list.get(0).get("roomId").isNull()).isTrue(); // 全部の部屋が先
	}

	@Test
	void 利用不可日は_同じ日と同じ範囲を二重に登録できない_D44() {
		body(postClosed(null, today, null), 201);
		assertThat(body(postClosed(null, today, null), 409).get("code").asString()).isEqualTo("RULE");
		body(postClosed(room1, today, null), 201); // 範囲が違えば入る
		assertThat(body(postClosed(room1, today, null), 409).get("code").asString()).isEqualTo("RULE");
		body(postClosed(room1, today.plusDays(1), null), 201); // 日が違えば入る
		assertThat(count("SELECT count(*) FROM closed_days")).isEqualTo(3);
	}

	@Test
	void 利用不可日は_日付と部屋と理由の長さを確かめる() {
		assertThat(body(postClosed(null, null, null), 400).get("fieldErrors").get("closedOn").asString()).isEqualTo("日付を入れてください");
		assertThat(body(postClosed(999_999L, today, null), 400).get("fieldErrors").get("roomId").asString())
			.isEqualTo("部屋を選び直してください");
		assertThat(body(postClosed(null, today, "あ".repeat(51)), 400).get("fieldErrors").get("reason").asString())
			.isEqualTo("理由は 50 文字までにしてください");
	}

	@Test
	void 利用不可日を消せる_古い版と消えた後は断る() {
		JsonNode a = body(postClosed(null, today, null), 201);
		long id = a.get("id").asLong();
		assertThat(mvc.delete().uri("/api/closed-days/" + id).queryParam("version", "5").exchange()).hasStatus(409);
		assertThat(mvc.delete().uri("/api/closed-days/" + id).queryParam("version", "0").exchange()).hasStatus(204);
		assertThat(mvc.delete().uri("/api/closed-days/" + id).queryParam("version", "0").exchange()).hasStatus(404);
	}

	// ---- 補助 ----

	private long activity() {
		Map<String, Object> b = new HashMap<>();
		b.put("heldOn", today.plusDays(3).toString());
		b.put("startTime", "19:00");
		b.put("endTime", "21:00");
		b.put("category", "READING");
		b.put("title", "架空の読書会");
		b.put("content", "");
		return body(post("/api/activities", b), 201).get("activity").get("id").asLong();
	}

	private MvcTestResult postOther(long room, LocalDate on, String start, String end, String label) {
		Map<String, Object> m = new HashMap<>();
		m.put("roomId", room);
		m.put("reservedOn", on.toString());
		m.put("startTime", start);
		m.put("endTime", end);
		m.put("label", label);
		return post("/api/other-reservations", m);
	}

	private MvcTestResult putOther(long id, long room, LocalDate on, String start, String end, String label, int version) {
		Map<String, Object> m = new HashMap<>();
		m.put("roomId", room);
		m.put("reservedOn", on.toString());
		m.put("startTime", start);
		m.put("endTime", end);
		m.put("label", label);
		m.put("version", version);
		return mvc.put().uri("/api/other-reservations/" + id).contentType(MediaType.APPLICATION_JSON)
			.content(json.writeValueAsString(m)).exchange();
	}

	private MvcTestResult postClosed(Long room, LocalDate on, String reason) {
		Map<String, Object> m = new HashMap<>();
		m.put("roomId", room);
		m.put("closedOn", on == null ? null : on.toString());
		m.put("reason", reason);
		return post("/api/closed-days", m);
	}

	private long count(String sql) {
		return jdbc.sql(sql).query(Long.class).single();
	}

	private MvcTestResult post(String uri, Map<String, ?> b) {
		return mvc.post().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b)).exchange();
	}

	private JsonNode body(MvcTestResult r, int status) {
		assertThat(r).hasStatus(status);
		return json.readTree(r.getResponse().getContentAsByteArray());
	}

}
