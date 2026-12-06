package example.circle.reservation;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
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
 * 日ごとの空きの表の API のテスト（要件定義書 R-8、決定事項 D-50〜D-52、#74）。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class DayAvailabilityApiTests {

	@Autowired
	MockMvcTester mvc;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	JsonMapper json;

	LocalDate day;

	long room1;

	long room2;

	@BeforeEach
	void clean() {
		removeAll();
		day = LocalDate.now(TimeConfig.ZONE).plusDays(7);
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
	void 何も無い日は_4つの部屋がすべて空で返る() {
		JsonNode r = body(get(day), 200);
		assertThat(r.get("date").asString()).isEqualTo(day.toString());
		assertThat(r.get("rooms")).hasSize(4);
		r.get("rooms").forEach(rm -> {
			assertThat(rm.get("own")).isEmpty();
			assertThat(rm.get("other")).isEmpty();
			assertThat(rm.get("closed")).isEmpty();
		});
	}

	@Test
	void 自分たちは有効な予約だけ_他団体は全部_その日と部屋のものだけが入る() {
		long a = activity();
		long b = activity();
		long c = activity();
		long d = activity();
		long pending = reserve(a, room1, day, "10:00", "12:00");
		long cancelled = reserve(b, room1, day, "13:00", "14:00");
		long rejected = reserve(c, room2, day, "13:00", "14:00");
		reserve(d, room2, day.plusDays(1), "10:00", "12:00"); // 別の日
		jdbc.sql("UPDATE reservations SET status = 'CONFIRMED' WHERE id = :id").param("id", pending).update();
		jdbc.sql("UPDATE reservations SET status = 'CANCELLED' WHERE id = :id").param("id", cancelled).update();
		jdbc.sql("UPDATE reservations SET status = 'REJECTED' WHERE id = :id").param("id", rejected).update();
		other(room2, day, "09:00", "10:00", "架空の団体");
		other(room2, day.plusDays(1), "09:00", "10:00", "別の日");

		JsonNode rooms = body(get(day), 200).get("rooms");
		JsonNode r1 = roomNode(rooms, room1);
		assertThat(r1.get("own")).hasSize(1);
		assertThat(r1.get("own").get(0).get("status").asString()).isEqualTo("CONFIRMED");
		assertThat(r1.get("own").get(0).get("activityTitle").asString()).isEqualTo("架空の読書会");
		assertThat(r1.get("other")).isEmpty();
		JsonNode r2 = roomNode(rooms, room2);
		assertThat(r2.get("own")).isEmpty(); // 不可と、別の日は入らない
		assertThat(r2.get("other")).hasSize(1);
		assertThat(r2.get("other").get(0).get("label").asString()).isEqualTo("架空の団体");
	}

	@Test
	void 利用不可日は_全部の部屋なら4つすべてに_1つの部屋ならその部屋だけに入る() {
		jdbc.sql("INSERT INTO closed_days (room_id, closed_on, reason) VALUES (NULL, :d, '架空の点検')")
			.param("d", day)
			.update();
		jdbc.sql("INSERT INTO closed_days (room_id, closed_on, reason) VALUES (:r, :d, '')")
			.param("r", room1)
			.param("d", day)
			.update();
		jdbc.sql("INSERT INTO closed_days (room_id, closed_on) VALUES (:r, :d)")
			.param("r", room2)
			.param("d", day.plusDays(1))
			.update();

		JsonNode rooms = body(get(day), 200).get("rooms");
		rooms.forEach(rm -> {
			boolean isRoom1 = rm.get("room").get("id").asLong() == room1;
			assertThat(rm.get("closed")).hasSize(isRoom1 ? 2 : 1);
			assertThat(rm.get("closed").get(0).get("reason").asString()).isEqualTo("架空の点検"); // 全部の部屋が先
		});
		assertThat(body(get(day.plusDays(1)), 200).get("rooms").size()).isEqualTo(4);
		assertThat(roomNode(body(get(day.plusDays(1)), 200).get("rooms"), room2).get("closed")).hasSize(1);
		assertThat(roomNode(body(get(day.plusDays(1)), 200).get("rooms"), room1).get("closed")).isEmpty();
	}

	@Test
	void 日付が無い_読めない日付は断る() {
		assertThat(mvc.get().uri("/api/venue/day").exchange()).hasStatus(400);
		assertThat(mvc.get().uri("/api/venue/day?date=あした").exchange()).hasStatus(400);
		assertThat(mvc.get().uri("/api/venue/day?date=2026-02-30").exchange()).hasStatus(400);
	}

	// ---- 補助 ----

	private JsonNode roomNode(JsonNode rooms, long roomId) {
		for (JsonNode rm : rooms) {
			if (rm.get("room").get("id").asLong() == roomId) {
				return rm;
			}
		}
		throw new AssertionError("部屋が無い: " + roomId);
	}

	private MvcTestResult get(LocalDate on) {
		return mvc.get().uri("/api/venue/day?date=" + on).exchange();
	}

	private long reserve(long activityId, long roomId, LocalDate on, String start, String end) {
		MvcTestResult r = mvc.post()
			.uri("/api/reservations")
			.contentType(MediaType.APPLICATION_JSON)
			.content(json.writeValueAsString(Map.of("activityId", activityId, "roomId", roomId, "reservedOn", on.toString(),
					"startTime", start, "endTime", end)))
			.exchange();
		return body(r, 201).get("id").asLong();
	}

	private void other(long roomId, LocalDate on, String start, String end, String label) {
		jdbc.sql("""
				INSERT INTO reservations (room_id, owner, reserved_on, start_time, end_time, label)
				VALUES (:r, 'OTHER', :d, :s::time, :e::time, :l)
				""")
			.param("r", roomId)
			.param("d", on)
			.param("s", start)
			.param("e", end)
			.param("l", label)
			.update();
	}

	private long roomId(String name) {
		return jdbc.sql("SELECT id FROM rooms WHERE name = :n").param("n", name).query(Long.class).single();
	}

	private long activity() {
		Map<String, Object> b = Map.of("heldOn", day.toString(), "startTime", "19:00", "endTime", "21:00", "category",
				"READING", "title", "架空の読書会", "content", "");
		MvcTestResult r = mvc.post()
			.uri("/api/activities")
			.contentType(MediaType.APPLICATION_JSON)
			.content(json.writeValueAsString(b))
			.exchange();
		return body(r, 201).get("activity").get("id").asLong();
	}

	private JsonNode body(MvcTestResult r, int status) {
		assertThat(r).hasStatus(status);
		return json.readTree(r.getResponse().getContentAsByteArray());
	}

}
