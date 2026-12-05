package example.circle.common;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import tools.jackson.databind.json.JsonMapper;

/**
 * 外のサイトから、ブラウザーを中継にして API を呼ばれるのを断る（要件定義書 2.11、#34）。
 * <ul>
 * <li>宛先（Host）が 127.0.0.1 か localhost でなければ断る。悪いサイトが自分の名前を 127.0.0.1 にすり替える手口
 * （DNS リバインディング）では、宛先にその悪いサイトの名前が残るため。</li>
 * <li>書き込み（GET・HEAD・OPTIONS 以外）で、呼び出し元（Origin）が付いていれば、このアプリの画面か API でなければ断る。
 * 別のサイトのページから、勝手に保存・削除させないため。</li>
 * <li>Origin が無い書き込みは、ブラウザーが付ける Sec-Fetch-Site も見て、別のサイト（cross-site・same-site）からなら断る
 * （設定や拡張機能で Origin が消えても守るため。レビューの指摘）。どちらも無い呼び出し（テスト・コマンド）は、ブラウザーからではないので通す。</li>
 * </ul>
 * あわせて、全部の返事（断りも）に守りのヘッダーを付け、大きすぎる中身を断る（#36）。
 * ポートを変えるときは、ORIGINS も直す（CLAUDE.md のポートのルール）。
 * API は 127.0.0.1 だけで待ち受けるので（server.address）、この PC の外からはもともとつながらない。
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class LocalOnlyFilter extends OncePerRequestFilter {

	private static final Set<String> HOSTS = Set.of("127.0.0.1", "localhost");

	/** 画面（Vite、5173）と API（8080）。CLAUDE.md のポートのルールと同じ */
	private static final Set<String> ORIGINS = Set.of("http://127.0.0.1:5173", "http://localhost:5173",
			"http://127.0.0.1:8080", "http://localhost:8080");

	private static final Set<String> READ_METHODS = Set.of("GET", "HEAD", "OPTIONS");

	/** Sec-Fetch-Site の値のうち、別のサイトからの呼び出しを表すもの */
	private static final Set<String> OTHER_SITES = Set.of("cross-site", "same-site");

	/**
	 * 送られる中身の上限（64 KiB）。いちばん大きい入力（2,000 文字の欄。日本語で約 6 KB）の 10 倍あれば足りる。
	 * とても大きな中身で API を重くさせないため。
	 */
	static final long MAX_BODY_BYTES = 64 * 1024;

	/** 断りの文を JSON にするだけなので、自分で持つ（Spring の部品を受け取らない） */
	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
			throws ServletException, IOException {
		addSafetyHeaders(response);
		if (request.getDispatcherType() == DispatcherType.ERROR) {
			// 思わぬ失敗で返事が作り直された時（/error へ回る）も、ヘッダーを付け直すだけにする（#36 のレビュー）
			chain.doFilter(request, response);
			return;
		}
		if (!HOSTS.contains(request.getServerName().toLowerCase(Locale.ROOT))) {
			reject(response, HttpStatus.FORBIDDEN, "FORBIDDEN", "この宛先からの呼び出しは受け付けていません");
			return;
		}
		if (READ_METHODS.contains(request.getMethod())) {
			chain.doFilter(request, response);
			return;
		}
		if (fromOtherSite(request)) {
			reject(response, HttpStatus.FORBIDDEN, "FORBIDDEN", "このアプリの画面以外からの保存は受け付けていません");
			return;
		}
		// 大きさの分からない送り方（分割転送）は、読み終えるまで大きさが分からないので断る。画面の fetch は使わない
		if (request.getHeader("Transfer-Encoding") != null) {
			reject(response, HttpStatus.LENGTH_REQUIRED, "LENGTH_REQUIRED", "送る内容の大きさが分かりません");
			return;
		}
		if (request.getContentLengthLong() > MAX_BODY_BYTES) {
			reject(response, HttpStatus.CONTENT_TOO_LARGE, "TOO_LARGE", "送る内容が大きすぎます");
			return;
		}
		chain.doFilter(request, response);
	}

	/** 思わぬ失敗で /error へ回った時も通り、守りのヘッダーを付け直す（返事が作り直されると消えるため） */
	@Override
	protected boolean shouldNotFilterErrorDispatch() {
		return false;
	}

	/**
	 * 守りのヘッダー（スキル security.md の「API の守り」）。
	 * nosniff: 返事を別の種類（スクリプトなど）と見誤らせない。X-Frame-Options・frame-ancestors: 枠（iframe）に入れさせない。
	 * default-src 'none': API の返事の中から何も読み込ませない。no-referrer: 行き先に元の URL を渡さない。no-store: 記録を残さない。
	 */
	private static void addSafetyHeaders(HttpServletResponse response) {
		response.setHeader("X-Content-Type-Options", "nosniff");
		response.setHeader("X-Frame-Options", "DENY");
		response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
		response.setHeader("Referrer-Policy", "no-referrer");
		response.setHeader("Cache-Control", "no-store");
	}

	/** 書き込みの呼び出し元が、このアプリの画面・API 以外のサイトか */
	private static boolean fromOtherSite(HttpServletRequest request) {
		String origin = request.getHeader("Origin");
		if (origin != null) {
			return !ORIGINS.contains(origin);
		}
		String site = request.getHeader("Sec-Fetch-Site");
		return site != null && OTHER_SITES.contains(site.toLowerCase(Locale.ROOT));
	}

	private static void reject(HttpServletResponse response, HttpStatus status, String code, String message)
			throws IOException {
		response.setStatus(status.value());
		response.setContentType(MediaType.APPLICATION_JSON_VALUE);
		response.setCharacterEncoding(StandardCharsets.UTF_8.name());
		response.getWriter().write(JSON.writeValueAsString(new ApiError(code, message, null)));
	}

}
