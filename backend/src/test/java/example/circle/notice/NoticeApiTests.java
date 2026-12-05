package example.circle.notice;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.YearMonth;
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
