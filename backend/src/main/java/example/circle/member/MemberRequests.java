package example.circle.member;

import java.time.LocalDate;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * 画面から届く内容。入力の決まりは要件定義書 2.10（画面でも同じ決まりで確かめる）。
 */
public final class MemberRequests {

	static final String NAME_REQUIRED = "名前を入れてください";

	static final String NAME_TOO_LONG = "名前は 50 文字までです";

	static final String JOINED_REQUIRED = "入会日を入れてください";

	static final String MEMO_TOO_LONG = "メモは 2,000 文字までです";

	private MemberRequests() {
	}

	/**
	 * 名前の前後の空白（全角の空白も）を、チェックの前に除く。
	 * こうしないと、全角の空白だけの名前が @NotBlank（半角の空白しか見ない）を通り抜ける。
	 * 50 文字も、除いた後で数える（画面の validate.ts と同じ）。
	 */
	static String stripName(String name) {
		return name == null ? null : name.strip();
	}

	/** 追加 */
	public record Create(@NotBlank(message = NAME_REQUIRED) @Size(max = 50, message = NAME_TOO_LONG) String name,
			@NotNull(message = JOINED_REQUIRED) LocalDate joinedOn,
			@Size(max = 2000, message = MEMO_TOO_LONG) String memo) {

		public Create {
			name = stripName(name);
		}

	}

	/** 編集。version は、画面が読んだ時の版の番号 */
	public record Update(@NotBlank(message = NAME_REQUIRED) @Size(max = 50, message = NAME_TOO_LONG) String name,
			@NotNull(message = JOINED_REQUIRED) LocalDate joinedOn,
			@Size(max = 2000, message = MEMO_TOO_LONG) String memo,
			@NotNull(message = "版の番号がありません。読み直してください") Integer version) {

		public Update {
			name = stripName(name);
		}

	}

	/** 状態の変更 */
	public record ChangeStatus(@NotNull(message = "状態を選んでください") MemberStatus status,
			@NotNull(message = "版の番号がありません。読み直してください") Integer version) {
	}

}
