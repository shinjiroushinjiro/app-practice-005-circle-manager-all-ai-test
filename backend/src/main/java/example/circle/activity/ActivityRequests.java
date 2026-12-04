package example.circle.activity;

import java.time.LocalDate;
import java.time.LocalTime;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * 画面から届く内容。入力の決まりは要件定義書 2.10（画面でも同じ決まりで確かめる）。
 * 時刻の決まり（15 分ごと・終了は開始より後）は、2 つの欄を見比べるので ActivityService で確かめる。
 */
public final class ActivityRequests {

	static final String TITLE_REQUIRED = "題名を入れてください";

	static final String TITLE_TOO_LONG = "題名は 100 文字までです";

	static final String CONTENT_TOO_LONG = "内容は 2,000 文字までです";

	static final String VERSION_REQUIRED = "版の番号がありません。読み直してください";

	private ActivityRequests() {
	}

	/** 題名の前後の空白（全角も）を、チェックの前に除く（メンバーの名前と同じ。#22） */
	static String strip(String s) {
		return s == null ? null : s.strip();
	}

	/** 追加 */
	public record Create(@NotNull(message = "日付を入れてください") LocalDate heldOn,
			@NotNull(message = "開始の時刻を入れてください") LocalTime startTime,
			@NotNull(message = "終了の時刻を入れてください") LocalTime endTime,
			@NotNull(message = "種類を選んでください") ActivityCategory category,
			@NotBlank(message = TITLE_REQUIRED) @Size(max = 100, message = TITLE_TOO_LONG) String title,
			@Size(max = 2000, message = CONTENT_TOO_LONG) String content) {

		public Create {
			title = strip(title);
		}

	}

	/** 編集。version は、画面が読んだ時の版の番号 */
	public record Update(@NotNull(message = "日付を入れてください") LocalDate heldOn,
			@NotNull(message = "開始の時刻を入れてください") LocalTime startTime,
			@NotNull(message = "終了の時刻を入れてください") LocalTime endTime,
			@NotNull(message = "種類を選んでください") ActivityCategory category,
			@NotBlank(message = TITLE_REQUIRED) @Size(max = 100, message = TITLE_TOO_LONG) String title,
			@Size(max = 2000, message = CONTENT_TOO_LONG) String content,
			@NotNull(message = VERSION_REQUIRED) Integer version) {

		public Update {
			title = strip(title);
		}

	}

	/** 中止の印の付け外し（A-5） */
	public record ChangeCancelled(@NotNull(message = "中止かどうかを選んでください") Boolean cancelled,
			@NotNull(message = VERSION_REQUIRED) Integer version) {
	}

	/** 欠席の付け外し（A-3）。最後の操作を正とするので、版の番号は使わない（4.2） */
	public record ChangeAbsent(@NotNull(message = "欠席かどうかを選んでください") Boolean absent) {
	}

}
