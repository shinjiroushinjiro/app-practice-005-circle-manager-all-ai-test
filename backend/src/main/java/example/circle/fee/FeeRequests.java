package example.circle.fee;

import java.time.LocalDate;
import java.time.YearMonth;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/**
 * 画面から届く内容。入力の決まりは要件定義書 2.10（画面でも同じ決まりで確かめる）。
 * 支払いの金額は受け取らない。サーバーが設定の月会費から決める（F-1・D-4）。
 */
public final class FeeRequests {

	static final String VERSION_REQUIRED = "版の番号がありません。読み直してください";

	private FeeRequests() {
	}

	/**
	 * 支払いの記録（F-1）。feeVersion は、画面が見ていた月会費の設定の版。
	 * 開きっぱなしの古い画面で、違う金額のつもりのまま記録しないようにする。
	 */
	public record RecordPayment(@NotNull(message = "メンバーを選んでください") Long memberId,
			@NotNull(message = "対象の月を入れてください") YearMonth targetMonth,
			@NotNull(message = "受け取った日を入れてください") LocalDate receivedOn,
			@NotNull(message = VERSION_REQUIRED) Integer feeVersion) {
	}

	/** 月会費の額の変更（D-4）。1〜1,000,000 円（2.10） */
	public record UpdateSettings(
			@NotNull(message = "月会費を入れてください") @Min(value = 1, message = "月会費は 1〜1,000,000 円です")
			@Max(value = 1_000_000, message = "月会費は 1〜1,000,000 円です") Integer monthlyFee,
			@NotNull(message = VERSION_REQUIRED) Integer version) {
	}

}
