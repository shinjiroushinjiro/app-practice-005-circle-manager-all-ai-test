package example.circle.member;

import static org.assertj.core.api.Assertions.assertThat;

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
import tools.jackson.databind.json.JsonMapper;

/**
 * メンバーの API のテスト（要件定義書 2.2・2.10・4.3・5 章、#19）。DB は Docker の PostgreSQL 18.7。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class MemberApiTests {

	@Autowired
	MockMvcTester mvc;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	JsonMapper json;

	@BeforeEach
	void clean() {
		jdbc.sql("DELETE FROM fee_payments").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
	}

	// ---- 追加（M-1） ----

	@Test
	void 追加すると在籍になり前後の空白は除かれる() {
		MvcTestResult r = post("/api/members", Map.of("name", "  架空 一郎  ", "joinedOn", "2026-04-01", "memo", "読書会から"));
		assertThat(r).hasStatus(201);
		assertThat(r).bodyJson().extractingPath("$.name").isEqualTo("架空 一郎");
		assertThat(r).bodyJson().extractingPath("$.status").isEqualTo("ACTIVE");
		assertThat(r).bodyJson().extractingPath("$.joinedOn").isEqualTo("2026-04-01");
		assertThat(r).bodyJson().extractingPath("$.version").isEqualTo(0);
	}

	@Test
	void 名前が空白だけなら断る() {
		MvcTestResult r = post("/api/members", Map.of("name", "   ", "joinedOn", "2026-04-01"));
		assertThat(r).hasStatus(400);
		assertThat(r).bodyJson().extractingPath("$.fieldErrors.name").isEqualTo("名前を入れてください");
	}

	@Test
	void 名前が全角の空白だけでも欄の断りにする() {
		// レビューの指摘: 以前は @NotBlank を通り抜け、DB で断られて 500 になっていた
		MvcTestResult r = post("/api/members", Map.of("name", "　　", "joinedOn", "2026-04-01"));
		assertThat(r).hasStatus(400);
		assertThat(r).bodyJson().extractingPath("$.fieldErrors.name").isEqualTo("名前を入れてください");
	}

	@Test
	void 名前の50文字は前後の空白を除いて数える() {
		// 画面（validate.ts）と同じ数え方
		MvcTestResult r = post("/api/members", Map.of("name", " " + "架".repeat(50) + "　", "joinedOn", "2026-04-01"));
		assertThat(r).hasStatus(201);
		assertThat(r).bodyJson().extractingPath("$.name").isEqualTo("架".repeat(50));
	}

	@Test
	void 名前は50文字まで() {
		assertThat(post("/api/members", Map.of("name", "架".repeat(50), "joinedOn", "2026-04-01"))).hasStatus(201);
		MvcTestResult r = post("/api/members", Map.of("name", "架".repeat(51), "joinedOn", "2026-04-01"));
		assertThat(r).hasStatus(400);
		assertThat(r).bodyJson().extractingPath("$.fieldErrors.name").isEqualTo("名前は 50 文字までです");
	}

	@Test
	void 入会日が無いかおかしければ断る() {
		MvcTestResult none = post("/api/members", Map.of("name", "架空 二郎"));
		assertThat(none).hasStatus(400);
		assertThat(none).bodyJson().extractingPath("$.fieldErrors.joinedOn").isEqualTo("入会日を入れてください");
		assertThat(post("/api/members", Map.of("name", "架空 二郎", "joinedOn", "2026-02-30"))).hasStatus(400);
	}

	@Test
	void メモは2000文字まで() {
		assertThat(post("/api/members", Map.of("name", "架空 三郎", "joinedOn", "2026-04-01", "memo", "a".repeat(2000))))
			.hasStatus(201);
		assertThat(post("/api/members", Map.of("name", "架空 三郎", "joinedOn", "2026-04-01", "memo", "a".repeat(2001))))
			.hasStatus(400);
	}

	// ---- 編集と古い画面（4.2・5.1） ----

	@Test
	void 編集すると版の番号が増え古い番号での保存は断る() {
		long id = create("架空 四郎");
		MvcTestResult first = put("/api/members/" + id,
				Map.of("name", "架空 四郎（改）", "joinedOn", "2026-05-01", "memo", "", "version", 0));
		assertThat(first).hasStatus(200);
		assertThat(first).bodyJson().extractingPath("$.version").isEqualTo(1);

		// 開きっぱなしの古い画面（版 0 のまま）から保存した
		MvcTestResult stale = put("/api/members/" + id,
				Map.of("name", "古い画面の名前", "joinedOn", "2026-04-01", "memo", "", "version", 0));
		assertThat(stale).hasStatus(409);
		assertThat(stale).bodyJson().extractingPath("$.code").isEqualTo("STALE");
		assertThat(name(id)).isEqualTo("架空 四郎（改）");
	}

	@Test
	void 無い人を直そうとしたら見つからないと返す() {
		MvcTestResult r = put("/api/members/999999",
				Map.of("name", "架空 五郎", "joinedOn", "2026-04-01", "memo", "", "version", 0));
		assertThat(r).hasStatus(404);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
	}

	// ---- 状態（M-2） ----

	@Test
	void 在籍と休止は行き来できる() {
		long id = create("架空 六郎");
		assertThat(status(id, "PAUSED", 0)).hasStatus(200);
		MvcTestResult back = status(id, "ACTIVE", 1);
		assertThat(back).hasStatus(200);
		assertThat(back).bodyJson().extractingPath("$.status").isEqualTo("ACTIVE");
	}

	@Test
	void 退会は戻せない() {
		long id = create("架空 七郎");
		assertThat(status(id, "LEFT", 0)).hasStatus(200);
		MvcTestResult r = status(id, "ACTIVE", 1);
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("RULE");
		assertThat(status(id, "PAUSED", 1)).hasStatus(409);
	}

	@Test
	void 古い画面からの状態の変更は断る() {
		long id = create("架空 八郎");
		assertThat(status(id, "PAUSED", 0)).hasStatus(200);
		MvcTestResult r = status(id, "LEFT", 0);
		assertThat(r).hasStatus(409);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("STALE");
	}

	@Test
	void ありえない状態の名前は断る() {
		long id = create("架空 九郎");
		assertThat(status(id, "SLEEPING", 0)).hasStatus(400);
	}

	// ---- 一覧（M-4） ----

	@Test
	void 状態で絞り込める() {
		long a = create("架空 在籍");
		long b = create("架空 休止");
		long c = create("架空 退会");
		status(b, "PAUSED", 0);
		status(c, "LEFT", 0);

		assertThat(mvc.get().uri("/api/members?status=ACTIVE&status=PAUSED").exchange()).bodyJson()
			.extractingPath("$[*].id")
			.asArray()
			.containsExactly((int) a, (int) b);
		assertThat(mvc.get().uri("/api/members").exchange()).bodyJson()
			.extractingPath("$[*].id")
			.asArray()
			.containsExactly((int) a, (int) b, (int) c);
	}

	// ---- 削除（4.3） ----

	@Test
	void 記録の無い人は消せる_古い版では消せない() {
		long id = create("架空 十郎");
		assertThat(mvc.delete().uri("/api/members/" + id + "?version=5").exchange()).hasStatus(409);
		assertThat(mvc.delete().uri("/api/members/" + id + "?version=0").exchange()).hasStatus(204);
		assertThat(mvc.get().uri("/api/members/" + id).exchange()).hasStatus(404);
	}

	@Test
	void 思わぬ形の送信は中身を見せずに断る() {
		MvcTestResult r = mvc.post()
			.uri("/api/members")
			.contentType(MediaType.APPLICATION_JSON)
			.content("{ これは JSON ではない")
			.exchange();
		assertThat(r).hasStatus(400);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
	}

	// ---- 補助 ----

	private MvcTestResult post(String uri, Map<String, ?> body) {
		return mvc.post().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)).exchange();
	}

	private MvcTestResult put(String uri, Map<String, ?> body) {
		return mvc.put().uri(uri).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)).exchange();
	}

	private MvcTestResult status(long id, String status, int version) {
		return put("/api/members/" + id + "/status", Map.of("status", status, "version", version));
	}

	private long create(String name) {
		MvcTestResult r = post("/api/members", Map.of("name", name, "joinedOn", "2026-04-01"));
		assertThat(r).hasStatus(201);
		return json.readTree(r.getResponse().getContentAsByteArray()).get("id").asLong();
	}

	private String name(long id) {
		return jdbc.sql("SELECT name FROM members WHERE id = :id").param("id", id).query(String.class).single();
	}

}
