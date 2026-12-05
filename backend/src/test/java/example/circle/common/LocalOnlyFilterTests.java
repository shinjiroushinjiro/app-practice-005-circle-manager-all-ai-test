package example.circle.common;

import static org.assertj.core.api.Assertions.assertThat;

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
	void 別のサイトからの削除も断る() {
		MvcTestResult r = mvc.delete()
			.uri("/api/members/1?version=0")
			.header("Host", "127.0.0.1:8080")
			.header("Origin", "https://evil.example")
			.exchange();
		assertThat(r).hasStatus(403);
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

	// ---- 補助 ----

	private MvcTestResult post(String host, String origin) {
		var req = mvc.post().uri("/api/members").header("Host", host).contentType(MediaType.APPLICATION_JSON).content(BODY);
		if (origin != null) {
			req = req.header("Origin", origin);
		}
		return req.exchange();
	}

	private long members() {
		return jdbc.sql("SELECT count(*) FROM members").query(Long.class).single();
	}

}
