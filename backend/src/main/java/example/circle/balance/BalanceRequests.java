package example.circle.balance;

import java.time.LocalDate;
import java.time.YearMonth;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 画面から届く内容。入力の決まりは要件定義書 2.10・D-54〜D-57（画面でも同じ決まりで確かめる） */
public final class BalanceRequests {

	static final String VERSION_REQUIRED = "版の番号がありません。読み直してください";

	static final String AMOUNT = "金額は 1〜1,000,000 円です";

	static final String MEMO = "メモは 100 文字までです";

	private BalanceRequests() {
	}

	/**
	 * 経費の登録（E-1）。reservationId は「経費に入れる」（E-2）の時だけ。
	 * confirmDuplicate は、同じ予約の経費がすでにある時に「それでも入れる」と確かめた印（D-57）。
	 */
	public record Create(Long reservationId, @NotNull(message = "日付を入れてください") LocalDate spentOn,
			@NotNull(message = "区分を選んでください") ExpenseCategory category,
			@NotNull(message = "金額を入れてください") @Min(value = 1, message = AMOUNT) @Max(value = 1_000_000, message = AMOUNT) Integer amount,
			@Size(max = 100, message = MEMO) String memo, Boolean confirmDuplicate) {
	}

	/** 経費を直す（E-1）。予約とのひも付きは変えない */
	public record Update(@NotNull(message = "日付を入れてください") LocalDate spentOn,
			@NotNull(message = "区分を選んでください") ExpenseCategory category,
			@NotNull(message = "金額を入れてください") @Min(value = 1, message = AMOUNT) @Max(value = 1_000_000, message = AMOUNT) Integer amount,
			@Size(max = 100, message = MEMO) String memo, @NotNull(message = VERSION_REQUIRED) Integer version) {
	}

	/** 初期残高の登録（E-4）。0〜10,000,000 円 */
	public record Register(@NotNull(message = "使い始めた月を入れてください") YearMonth startMonth,
			@NotNull(message = "金額を入れてください") @Min(value = 0, message = "初期残高は 0〜10,000,000 円です")
			@Max(value = 10_000_000, message = "初期残高は 0〜10,000,000 円です") Integer amount) {
	}

	/** 初期残高を直す */
	public record ChangeOpening(@NotNull(message = "使い始めた月を入れてください") YearMonth startMonth,
			@NotNull(message = "金額を入れてください") @Min(value = 0, message = "初期残高は 0〜10,000,000 円です")
			@Max(value = 10_000_000, message = "初期残高は 0〜10,000,000 円です") Integer amount,
			@NotNull(message = VERSION_REQUIRED) Integer version) {
	}

}
