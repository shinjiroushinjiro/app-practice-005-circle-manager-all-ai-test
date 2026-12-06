package example.circle.activity;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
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
 * 活動と出欠の API のテスト（要件定義書 2.3・4.3・5.2、決定事項 D-14〜D-18、#30）。
 * 日付は「今日（日本）」からの相対で作る。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class ActivityApiTests {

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

	// ---- 追加と対象者（A-2・D-15） ----

	@Test
	void 作ると在籍で活動の日までに入会した人だけが参加予定になる() {
		long a = member("架空 在籍", today.minusMonths(1));
		long b = member("架空 休止", today.minusMonths(1));
		status(b, "PAUSED");
		long c = member("架空 当日入会", today.plusDays(7)); // 入会日と同じ日の活動は対象（D-15）
		member("架空 後で入会", today.plusDays(8));

		JsonNode d = activity(today.plusDays(7));
		assertThat(memberIds(d)).containsExactly(a, c);
		assertThat(d.at("/activity/targetCount").asInt()).isEqualTo(2);
		assertThat(d.at("/activity/attendingCount").asInt()).isEqualTo(2);
		assertThat(d.at("/activity/absentCount").asInt()).isZero();
	}

	@Test
	void 在籍が0人でも作れる() {
		JsonNode d = activity(today.plusDays(3));
		assertThat(d.at("/activity/targetCount").asInt()).isZero();
	}

	// ---- 欠席（A-3・A-4） ----

	@Test
	void 欠席を付けると人数が変わり戻せる() {
		long a = member("架空 一郎", today.minusMonths(1));
		member("架空 二郎", today.minusMonths(1));
		long id = activity(today.plusDays(1)).at("/activity/id").asLong();

		JsonNode d = body(absent(id, a, true));
		assertThat(d.at("/activity/absentCount").asInt()).isEqualTo(1);
		assertThat(d.at("/activity/attendingCount").asInt()).isEqualTo(1);
		assertThat(d.at("/attendances/0/absent").asBoolean()).isTrue();

		JsonNode back = body(absent(id, a, false));
		assertThat(back.at("/activity/absentCount").asInt()).isZero();
	}

	@Test
	void 対象者でない人の欠席は断る() {
		long id = activity(today.plusDays(1)).at("/activity/id").asLong();
		long late = member("架空 後から", today.plusDays(5));
		MvcTestResult r = absent(id, late, true);
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("RULE");
	}

	// ---- 中止（A-5・5.2） ----

	@Test
	void 中止の活動は出欠を変えられず_中止を外せば変えられる() {
		long a = member("架空 一郎", today.minusMonths(1));
		long id = activity(today.plusDays(1)).at("/activity/id").asLong();
		assertThat(cancel(id, true, 0)).hasStatus(200);

		MvcTestResult r = absent(id, a, true);
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("RULE");

		assertThat(cancel(id, false, 1)).hasStatus(200);
		assertThat(absent(id, a, true)).hasStatus(200);
	}

	@Test
	void 古い画面からの中止は断る() {
		long id = activity(today.plusDays(1)).at("/activity/id").asLong();
		assertThat(cancel(id, true, 0)).hasStatus(200);
		MvcTestResult r = cancel(id, false, 0);
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("STALE");
	}

	// ---- 入力の決まり（2.10） ----

	@Test
	void 終了は開始より後で時刻は15分ごと() {
		MvcTestResult same = post("/api/activities", activityBody(today, "19:00", "19:00", "題名"));
		assertThat(same).hasStatus(400);
		assertThat(same).bodyJson().extractingPath("$.fieldErrors.endTime").isEqualTo("終了は開始より後にしてください");

		MvcTestResult odd = post("/api/activities", activityBody(today, "19:10", "21:00", "題名"));
		assertThat(odd).hasStatus(400);
		assertThat(odd).bodyJson().extractingPath("$.fieldErrors.startTime").isEqualTo("時刻は 15 分ごとにしてください");
	}

	@Test
	void 題名は必須で100文字まで_全角の空白だけも断る() {
		assertThat(post("/api/activities", activityBody(today, "19:00", "21:00", "　"))).hasStatus(400);
		assertThat(post("/api/activities", activityBody(today, "19:00", "21:00", "あ".repeat(100)))).hasStatus(201);
		MvcTestResult r = post("/api/activities", activityBody(today, "19:00", "21:00", "あ".repeat(101)));
		assertThat(r).hasStatus(400);
		assertThat(r).bodyJson().extractingPath("$.fieldErrors.title").isEqualTo("題名は 100 文字までです");
	}

	// ---- 一覧と次の活動（A-7・H-1・D-14） ----

	@Test
	void 次の活動は今日を含み中止を飛ばす() {
		activity(today.minusDays(1));
		long cancelled = activity(today).at("/activity/id").asLong();
		cancel(cancelled, true, 0);
		long next = activity(today.plusDays(2)).at("/activity/id").asLong();
		assertThat(body(mvc.get().uri("/api/activities/next").exchange()).at("/id").asLong()).isEqualTo(next);

		long todays = activity(today).at("/activity/id").asLong();
		assertThat(body(mvc.get().uri("/api/activities/next").exchange()).at("/id").asLong()).isEqualTo(todays);
	}

	@Test
	void 次の活動が無ければ204() {
		activity(today.minusDays(1));
		assertThat(mvc.get().uri("/api/activities/next").exchange()).hasStatus(204);
	}

	@Test
	void 月の一覧は日付の順() {
		YearMonth month = YearMonth.from(today);
		LocalDate last = month.atEndOfMonth();
		LocalDate first = month.atDay(1);
		activity(last);
		activity(first);
		activity(month.plusMonths(1).atDay(1)); // 次の月は入らない
		JsonNode list = body(mvc.get().uri("/api/activities?month=" + month).exchange());
		assertThat(list.size()).isEqualTo(2);
		assertThat(list.get(0).at("/heldOn").asString()).isEqualTo(first.toString());
		assertThat(list.get(1).at("/heldOn").asString()).isEqualTo(last.toString());
	}

	// ---- 削除（4.3） ----

	@Test
	void まだ来ていない活動だけ消せ_出欠も一緒に消える() {
		member("架空 一郎", today.minusMonths(1));
		long past = activity(today.minusDays(1)).at("/activity/id").asLong();
		long future = activity(today.plusDays(1)).at("/activity/id").asLong();

		MvcTestResult r = mvc.delete().uri("/api/activities/" + past + "?version=0").exchange();
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("RULE");

		assertThat(mvc.delete().uri("/api/activities/" + future + "?version=0").exchange()).hasStatus(204);
		assertThat(count("SELECT count(*) FROM attendances WHERE activity_id = " + future)).isZero();
	}

	@Test
	void 過ぎた活動の日付は変えられず_題名は直せる() {
		long past = activity(today.minusDays(1)).at("/activity/id").asLong();
		Map<String, Object> moved = new HashMap<>(activityBody(today.plusDays(1), "19:00", "21:00", "架空の読書会"));
		moved.put("version", 0);
		MvcTestResult r = put("/api/activities/" + past, moved);
		assertThat(r).hasStatus(400);
		assertThat(r).bodyJson().extractingPath("$.fieldErrors.heldOn").isEqualTo("過ぎた活動の日付は変えられません");
		// 先へ動かして消す、という抜け道は無い
		assertThat(mvc.delete().uri("/api/activities/" + past + "?version=0").exchange()).hasStatus(409);

		Map<String, Object> renamed = new HashMap<>(activityBody(today.minusDays(1), "19:00", "21:00", "題名だけ直す"));
		renamed.put("version", 0);
		assertThat(put("/api/activities/" + past, renamed)).hasStatus(200);
	}

	// ---- メンバーの変化に合わせる（A-6・D-14・D-16・D-17） ----

	@Test
	void 後から入った人はまだ来ていない活動だけの対象になる() {
		long past = activity(today.minusDays(1)).at("/activity/id").asLong();
		long todays = activity(today).at("/activity/id").asLong();
		long future = activity(today.plusDays(7)).at("/activity/id").asLong();
		long newcomer = member("架空 新人", today.minusMonths(1));

		assertThat(targets(past)).doesNotContain(newcomer);
		assertThat(targets(todays)).contains(newcomer); // 今日は「まだ来ていない」（D-14）
		assertThat(targets(future)).contains(newcomer);
	}

	@Test
	void 休止するとまだ来ていない活動から外れ_過去は残り_在籍に戻すと戻る() {
		long a = member("架空 一郎", today.minusMonths(1));
		long past = activity(today.minusDays(1)).at("/activity/id").asLong();
		long future = activity(today.plusDays(7)).at("/activity/id").asLong();
		absent(future, a, true);

		status(a, "PAUSED");
		assertThat(targets(past)).contains(a);
		assertThat(targets(future)).doesNotContain(a);

		status(a, "ACTIVE");
		assertThat(targets(future)).contains(a);
		// 外れた時に欠席の印も消え、「参加予定」で戻る（D-16）
		assertThat(count("SELECT count(*) FROM attendances WHERE absent AND member_id = " + a)).isZero();
	}

	@Test
	void 退会してもまだ来ていない活動から外れる() {
		long a = member("架空 一郎", today.minusMonths(1));
		long future = activity(today.plusDays(7)).at("/activity/id").asLong();
		status(a, "LEFT");
		assertThat(targets(future)).doesNotContain(a);
	}

	@Test
	void 退会した人の欠席は_過去の活動なら変えられ_まだ来ていない活動は断る_5章() {
		long a = member("架空 一郎", today.minusMonths(1));
		long past = activity(today.minusDays(1)).at("/activity/id").asLong();
		long future = activity(today.plusDays(7)).at("/activity/id").asLong();
		status(a, "LEFT");

		assertThat(absent(past, a, true)).hasStatus(200); // 過去の行は残っているので、変えられる
		assertThat(absent(future, a, true)).hasStatus(409); // 対象から外れているので、断る
	}

	@Test
	void 入会日を後ろへ直すとその前のまだ来ていない活動から外れる() {
		long a = member("架空 一郎", today.minusMonths(1));
		long soon = activity(today.plusDays(1)).at("/activity/id").asLong();
		long later = activity(today.plusDays(10)).at("/activity/id").asLong();
		MvcTestResult r = put("/api/members/" + a,
				Map.of("name", "架空 一郎", "joinedOn", today.plusDays(5).toString(), "memo", "", "version", 0));
		assertThat(r).hasStatus(200);
		assertThat(targets(soon)).doesNotContain(a);
		assertThat(targets(later)).contains(a);
	}

	@Test
	void 活動の日付を変えても対象者は変わらない() {
		long a = member("架空 一郎", today.minusMonths(1));
		long id = activity(today.plusDays(1)).at("/activity/id").asLong();
		Map<String, Object> b = new HashMap<>(activityBody(today.minusMonths(2), "19:00", "21:00", "日付を変えた"));
		b.put("version", 0);
		assertThat(put("/api/activities/" + id, b)).hasStatus(200);
		assertThat(targets(id)).containsExactly(a); // 入会日より前の日付になっても、作った時のまま（D-17）
	}

	// ---- メンバーの削除（D-18） ----

	@Test
	void まだ来ていない活動の参加予定だけの人は消せる() {
		long a = member("架空 間違い", today.minusMonths(1));
		long future = activity(today.plusDays(1)).at("/activity/id").asLong();
		assertThat(targets(future)).contains(a);
		assertThat(mvc.delete().uri("/api/members/" + a + "?version=0").exchange()).hasStatus(204);
		assertThat(targets(future)).doesNotContain(a);
	}

	@Test
	void 過去の出欠がある人は消せず何も変わらない() {
		long a = member("架空 一郎", today.minusMonths(1));
		activity(today.minusDays(1));
		long future = activity(today.plusDays(1)).at("/activity/id").asLong();
		MvcTestResult r = mvc.delete().uri("/api/members/" + a + "?version=0").exchange();
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("RULE");
		assertThat(targets(future)).contains(a); // 途中まで外した分も元に戻る
	}

	// ---- 安全 ----

	@Test
	void 普段の設定ではテスト用のDBを空にするAPIは無い() {
		member("架空 一郎", today.minusMonths(1));
		assertThat(mvc.post().uri("/api/e2e/reset").exchange()).hasStatus(404);
		assertThat(count("SELECT count(*) FROM members")).isEqualTo(1);
	}

	// ---- 補助 ----

	private long member(String name, LocalDate joinedOn) {
		MvcTestResult r = post("/api/members", Map.of("name", name, "joinedOn", joinedOn.toString()));
		assertThat(r).hasStatus(201);
		return body(r).get("id").asLong();
	}

	private void status(long memberId, String status) {
		int version = body(mvc.get().uri("/api/members/" + memberId).exchange()).get("version").asInt();
		assertThat(put("/api/members/" + memberId + "/status", Map.of("status", status, "version", version)))
			.hasStatus(200);
	}

	private Map<String, Object> activityBody(LocalDate heldOn, String start, String end, String title) {
		return Map.of("heldOn", heldOn.toString(), "startTime", start, "endTime", end, "category", "READING", "title",
				title, "content", "");
	}

	private JsonNode activity(LocalDate heldOn) {
		MvcTestResult r = post("/api/activities", activityBody(heldOn, "19:00", "21:00", "架空の読書会"));
		assertThat(r).hasStatus(201);
		return body(r);
	}

	private MvcTestResult absent(long activityId, long memberId, boolean absent) {
		return put("/api/activities/" + activityId + "/attendances/" + memberId, Map.of("absent", absent));
	}

	private MvcTestResult cancel(long activityId, boolean cancelled, int version) {
		return put("/api/activities/" + activityId + "/cancelled", Map.of("cancelled", cancelled, "version", version));
	}

	private List<Long> targets(long activityId) {
		return memberIds(body(mvc.get().uri("/api/activities/" + activityId).exchange()));
	}

	private static List<Long> memberIds(JsonNode detail) {
		List<Long> ids = new ArrayList<>();
		detail.get("attendances").forEach(n -> ids.add(n.get("memberId").asLong()));
		return ids;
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

}
