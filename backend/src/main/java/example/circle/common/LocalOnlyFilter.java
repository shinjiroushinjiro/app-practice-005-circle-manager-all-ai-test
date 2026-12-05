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

	/** 断りの文を JSON にするだけなので、自分で持つ（Spring の部品を受け取らない） */
	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
			throws ServletException, IOException {
		if (!HOSTS.contains(request.getServerName().toLowerCase(Locale.ROOT))) {
			reject(response, "この宛先からの呼び出しは受け付けていません");
			return;
		}
		if (!READ_METHODS.contains(request.getMethod()) && fromOtherSite(request)) {
			reject(response, "このアプリの画面以外からの保存は受け付けていません");
			return;
		}
		chain.doFilter(request, response);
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

	private void reject(HttpServletResponse response, String message) throws IOException {
		response.setStatus(HttpStatus.FORBIDDEN.value());
		response.setContentType(MediaType.APPLICATION_JSON_VALUE);
		response.setCharacterEncoding(StandardCharsets.UTF_8.name());
		response.getWriter().write(JSON.writeValueAsString(new ApiError("FORBIDDEN", message, null)));
	}

}
