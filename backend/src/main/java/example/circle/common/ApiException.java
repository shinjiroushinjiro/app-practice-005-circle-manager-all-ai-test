package example.circle.common;

import org.springframework.http.HttpStatus;

/**
 * 画面に理由を伝えて断るための例外。code は画面が見分けに使い、message はそのまま画面に出す。
 */
public class ApiException extends RuntimeException {

	private static final long serialVersionUID = 1L;

	private final HttpStatus status;

	private final String code;

	public ApiException(HttpStatus status, String code, String message) {
		super(message);
		this.status = status;
		this.code = code;
	}

	public HttpStatus status() {
		return status;
	}

	public String code() {
		return code;
	}

	/** 見つからない（他の画面で消された可能性がある。5.1） */
	public static ApiException notFound(String what) {
		return new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", what + "が見つかりません（消された可能性があります）");
	}

	/** 開きっぱなしの古い画面から保存した（版の番号が合わない。4.2） */
	public static ApiException stale() {
		return new ApiException(HttpStatus.CONFLICT, "STALE", "他の画面で変わりました。読み直してから、もう一度保存してください");
	}

	/** 決まりに合わない操作（例: 退会した人を戻す） */
	public static ApiException rule(String message) {
		return new ApiException(HttpStatus.CONFLICT, "RULE", message);
	}

}
