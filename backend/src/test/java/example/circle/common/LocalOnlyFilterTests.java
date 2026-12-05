package example.circle.common;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

import example.circle.TestcontainersConfiguration;
import jakarta.servlet.DispatcherType;

/**
 * 外のサイトからの呼び出しを断る守り（LocalOnlyFilter、#34）のテスト。
 * 断った時は、何も保存されていないことも確かめる。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class LocalOnlyFilterTests {

	private static final String BODY = "{\"name\":\"架空 一郎\",\"joinedOn\":\"2026-04-01\"}";

	@Autowired
	MockMvcTester mvc;

	@Autowired
	JdbcClient jdbc;

	@BeforeEach
	void clean() {
		jdbc.sql("DELETE FROM fee_payments").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
	}

	// ---- 宛先（Host）: DNS リバインディング ----

	@Test
	void 宛先が外の名前なら読むのも断る() {
		MvcTestResult r = mvc.get().uri("/api/members").header("Host", "evil.example:8080").exchange();
		assertThat(r).hasStatus(403);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
	}

	@Test
	void 宛先が外の名前なら保存も断り_何も残らない() {
		MvcTestResult r = post("evil.example:8080", null);
		assertThat(r).hasStatus(403);
		assertThat(members()).isZero();
	}

	@Test
	void 宛先が127か_localhostなら通す_大文字でも() {
		assertThat(mvc.get().uri("/api/members").header("Host", "127.0.0.1:8080").exchange()).hasStatus(200);
		assertThat(mvc.get().uri("/api/members").header("Host", "localhost:5173").exchange()).hasStatus(200);
		assertThat(mvc.get().uri("/api/members").header("Host", "LOCALHOST:8080").exchange()).hasStatus(200);
	}

	@Test
	void 宛先が似た名前なら断る() {
		assertThat(mvc.get().uri("/api/members").header("Host", "localhost.evil.example").exchange()).hasStatus(403);
		assertThat(mvc.get().uri("/api/members").header("Host", "127.0.0.1.evil.example").exchange()).hasStatus(403);
	}

	// ---- 呼び出し元（Origin）: 別のサイトからの書き込み ----

	@Test
	void 別のサイトからの保存は断り_何も残らない() {
		MvcTestResult r = post("127.0.0.1:8080", "https://evil.example");
		assertThat(r).hasStatus(403);
		assertThat(members()).isZero();
		assertThat(post("127.0.0.1:8080", "null")).hasStatus(403); // ファイルや埋め込みのページから
		assertThat(post("127.0.0.1:8080", "http://127.0.0.1:3000")).hasStatus(403); // 同じ PC の別のアプリ
		assertThat(members()).isZero();
	}

	@Test
	void 別のサイトからの削除も断り_本当にいる人が残る() {
		assertThat(post("127.0.0.1:5173", "http://127.0.0.1:5173")).hasStatus(201);
		long id = jdbc.sql("SELECT id FROM members").query(Long.class).single();
		MvcTestResult r = mvc.delete()
			.uri("/api/members/" + id + "?version=0")
			.header("Host", "127.0.0.1:8080")
			.header("Origin", "https://evil.example")
			.exchange();
		assertThat(r).hasStatus(403);
		assertThat(members()).isEqualTo(1);
	}

	@Test
	void 呼び出し元が消えていても_ブラウザーが別のサイトと言えば断る() {
		// 設定や拡張機能で Origin が消えても、Sec-Fetch-Site で守る（レビューの指摘）
		assertThat(postWithSite("cross-site")).hasStatus(403);
		assertThat(postWithSite("same-site")).hasStatus(403); // 同じ PC の別のポートのアプリなど
		assertThat(members()).isZero();
		assertThat(postWithSite("same-origin")).hasStatus(201);
		assertThat(postWithSite("none")).hasStatus(201); // アドレス欄やブックマークから（自分の操作）
	}

	@Test
	void このアプリの画面からの保存は通す() {
		assertThat(post("127.0.0.1:5173", "http://127.0.0.1:5173")).hasStatus(201);
		assertThat(post("localhost:5173", "http://localhost:5173")).hasStatus(201);
		assertThat(members()).isEqualTo(2);
	}

	@Test
	void 呼び出し元が無い保存は通す_ブラウザーからではない() {
		assertThat(post("127.0.0.1:8080", null)).hasStatus(201);
	}

	// ---- 守りのヘッダー（#36） ----

	@Test
	void 成功にも断りにも守りのヘッダーが付く() {
		assertSafetyHeaders(mvc.get().uri("/api/members").header("Host", "127.0.0.1:8080").exchange(), 200);
		assertSafetyHeaders(mvc.get().uri("/api/members/999999").header("Host", "127.0.0.1:8080").exchange(), 404);
		assertSafetyHeaders(mvc.get().uri("/api/members").header("Host", "evil.example").exchange(), 403);
		assertSafetyHeaders(post("127.0.0.1:8080", "https://evil.example"), 403);
	}

	// ---- 中身の大きさ（#36） ----

	@Test
	void 大きすぎる中身は断り_何も残らない() {
		String memo = "架".repeat((int) LocalOnlyFilter.MAX_BODY_BYTES); // 3 バイトの文字なので上限を超える
		MvcTestResult r = mvc.post()
			.uri("/api/members")
			.header("Host", "127.0.0.1:8080")
			.contentType(MediaType.APPLICATION_JSON)
			.content("{\"name\":\"架空 一郎\",\"joinedOn\":\"2026-04-01\",\"memo\":\"" + memo + "\"}")
			.exchange();
		assertThat(r).hasStatus(413);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("TOO_LARGE");
		assertThat(members()).isZero();
	}

	@Test
	void 大きさの分からない送り方は断る() {
		MvcTestResult r = mvc.post()
			.uri("/api/members")
			.header("Host", "127.0.0.1:8080")
			.header("Transfer-Encoding", "chunked")
			.contentType(MediaType.APPLICATION_JSON)
			.content(BODY)
			.exchange();
		assertThat(r).hasStatus(411);
		assertThat(r).bodyJson().extractingPath("$.code").isEqualTo("LENGTH_REQUIRED");
		assertThat(members()).isZero();
	}

	@Test
	void 思わぬ失敗で_error_へ回った時もヘッダーを付け直す() throws Exception {
		// レビューの指摘: 返事が作り直されると、最初に付けたヘッダーが消えるため
		MockHttpServletRequest req = new MockHttpServletRequest("GET", "/error");
		req.setDispatcherType(DispatcherType.ERROR);
		MockHttpServletResponse res = new MockHttpServletResponse();
		MockFilterChain chain = new MockFilterChain();
		new LocalOnlyFilter().doFilter(req, res, chain);
		assertThat(chain.getRequest()).isSameAs(req); // 先へ進んだ
		assertThat(res.getHeader("X-Frame-Options")).isEqualTo("DENY");
		assertThat(res.getHeader("Cache-Control")).isEqualTo("no-store");
	}

	@Test
	void 上限より小さい中身は通す() {
		// 2,000 文字のメモ（いちばん大きい入力）は通る
		MvcTestResult r = mvc.post()
			.uri("/api/members")
			.header("Host", "127.0.0.1:8080")
			.contentType(MediaType.APPLICATION_JSON)
			.content("{\"name\":\"架空 一郎\",\"joinedOn\":\"2026-04-01\",\"memo\":\"" + "架".repeat(2000) + "\"}")
			.exchange();
		assertThat(r).hasStatus(201);
	}

	// ---- 補助 ----

	private static void assertSafetyHeaders(MvcTestResult r, int status) {
		assertThat(r).hasStatus(status);
		assertThat(r).headers().hasValue("X-Content-Type-Options", "nosniff");
		assertThat(r).headers().hasValue("X-Frame-Options", "DENY");
		assertThat(r).headers().hasValue("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
		assertThat(r).headers().hasValue("Referrer-Policy", "no-referrer");
		assertThat(r).headers().hasValue("Cache-Control", "no-store");
	}

	private MvcTestResult post(String host, String origin) {
		var req = mvc.post().uri("/api/members").header("Host", host).contentType(MediaType.APPLICATION_JSON).content(BODY);
		if (origin != null) {
			req = req.header("Origin", origin);
		}
		return req.exchange();
	}

	private MvcTestResult postWithSite(String site) {
		return mvc.post()
			.uri("/api/members")
			.header("Host", "127.0.0.1:8080")
			.header("Sec-Fetch-Site", site)
			.contentType(MediaType.APPLICATION_JSON)
			.content(BODY)
			.exchange();
	}

	private long members() {
		return jdbc.sql("SELECT count(*) FROM members").query(Long.class).single();
	}

}
