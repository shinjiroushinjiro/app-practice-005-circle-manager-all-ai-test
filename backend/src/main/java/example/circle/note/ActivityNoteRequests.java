package example.circle.note;

import jakarta.validation.constraints.Size;

/**
 * 画面から届く内容。入力の決まりは要件定義書 2.10・D-32（各欄 2,000 文字まで。どれか 1 つは書く）。
 * 「どれか 1 つは書く」は 4 つの欄を見比べるので、NoteService で確かめる。
 */
public final class ActivityNoteRequests {

	static final String TOO_LONG = "2,000 文字までです";

	private ActivityNoteRequests() {
	}

	/** 前後の空白（全角も）を除く。無い欄は空の文字にする */
	static String strip(String s) {
		return s == null ? "" : s.strip();
	}

	/**
	 * 保存（新しく書く・直す）。version は、直す時は画面が読んだ時の版の番号、新しく書く時は null。
	 */
	public record Save(@Size(max = 2000, message = "当日の内容は " + TOO_LONG) String content,
			@Size(max = 2000, message = "良かった点は " + TOO_LONG) String goodPoints,
			@Size(max = 2000, message = "改善点は " + TOO_LONG) String improvements,
			@Size(max = 2000, message = "次回への申し送りは " + TOO_LONG) String handover, Integer version) {

		public Save {
			content = strip(content);
			goodPoints = strip(goodPoints);
			improvements = strip(improvements);
			handover = strip(handover);
		}

	}

}
