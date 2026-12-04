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

	/** 追加 */
	public record Create(@NotBlank(message = NAME_REQUIRED) @Size(max = 50, message = NAME_TOO_LONG) String name,
			@NotNull(message = JOINED_REQUIRED) LocalDate joinedOn,
			@Size(max = 2000, message = MEMO_TOO_LONG) String memo) {
	}

	/** 編集。version は、画面が読んだ時の版の番号 */
	public record Update(@NotBlank(message = NAME_REQUIRED) @Size(max = 50, message = NAME_TOO_LONG) String name,
			@NotNull(message = JOINED_REQUIRED) LocalDate joinedOn,
			@Size(max = 2000, message = MEMO_TOO_LONG) String memo,
			@NotNull(message = "版の番号がありません。読み直してください") Integer version) {
	}

	/** 状態の変更 */
	public record ChangeStatus(@NotNull(message = "状態を選んでください") MemberStatus status,
			@NotNull(message = "版の番号がありません。読み直してください") Integer version) {
	}

}
