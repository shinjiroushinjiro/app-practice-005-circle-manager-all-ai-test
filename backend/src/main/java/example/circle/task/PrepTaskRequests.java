package example.circle.task;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * 画面から届く内容。入力の決まりは要件定義書 2.10（内容は 1〜100 文字。画面でも同じ決まりで確かめる）。
 */
public final class PrepTaskRequests {

	static final String CONTENT_REQUIRED = "準備の内容を入れてください";

	static final String CONTENT_TOO_LONG = "準備の内容は 100 文字までです";

	static final String VERSION_REQUIRED = "版の番号がありません。読み直してください";

	private PrepTaskRequests() {
	}

	/** 前後の空白（全角も）を、チェックの前に除く（メンバーの名前と同じ） */
	static String strip(String s) {
		return s == null ? null : s.strip();
	}

	/** 追加 */
	public record Create(@NotBlank(message = CONTENT_REQUIRED) @Size(max = 100, message = CONTENT_TOO_LONG) String content) {

		public Create {
			content = strip(content);
		}

	}

	/** 内容を直す。version は、画面が読んだ時の版の番号 */
	public record UpdateContent(
			@NotBlank(message = CONTENT_REQUIRED) @Size(max = 100, message = CONTENT_TOO_LONG) String content,
			@NotNull(message = VERSION_REQUIRED) Integer version) {

		public UpdateContent {
			content = strip(content);
		}

	}

	/** 完了・未完了の切り替え（T-2） */
	public record ChangeDone(@NotNull(message = "完了かどうかを選んでください") Boolean done,
			@NotNull(message = VERSION_REQUIRED) Integer version) {
	}

}
