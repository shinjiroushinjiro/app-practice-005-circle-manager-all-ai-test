package example.circle.reservation;

import java.time.LocalDate;
import java.time.LocalTime;

import jakarta.validation.constraints.NotNull;

/**
 * 画面から届く内容。時刻の決まり（15 分ごと・終了は開始より後）は、2 つの欄を見比べるので ReservationService で確かめる。
 */
public final class ReservationRequests {

	static final String VERSION_REQUIRED = "版の番号がありません。読み直してください";

	private ReservationRequests() {
	}

	/** 新しく登録（D-39）。最初の状態は申請中 */
	public record Create(@NotNull(message = "活動を選んでください") Long activityId,
			@NotNull(message = "部屋を選んでください") Long roomId,
			@NotNull(message = "日付を入れてください") LocalDate reservedOn,
			@NotNull(message = "開始の時刻を入れてください") LocalTime startTime,
			@NotNull(message = "終了の時刻を入れてください") LocalTime endTime) {
	}

	/** 部屋・日付・時刻を直す（D-40）。version は、画面が読んだ時の版の番号 */
	public record Update(@NotNull(message = "部屋を選んでください") Long roomId,
			@NotNull(message = "日付を入れてください") LocalDate reservedOn,
			@NotNull(message = "開始の時刻を入れてください") LocalTime startTime,
			@NotNull(message = "終了の時刻を入れてください") LocalTime endTime,
			@NotNull(message = VERSION_REQUIRED) Integer version) {
	}

	/** 保存の前の、警告の問い合わせ（D-45）。excludeId は、直している予約の id（新しい予約なら無し） */
	public record Check(@NotNull(message = "活動を選んでください") Long activityId,
			@NotNull(message = "部屋を選んでください") Long roomId,
			@NotNull(message = "日付を入れてください") LocalDate reservedOn,
			@NotNull(message = "開始の時刻を入れてください") LocalTime startTime,
			@NotNull(message = "終了の時刻を入れてください") LocalTime endTime, Long excludeId) {
	}

	/** 状態を変える（D-40） */
	public record ChangeStatus(@NotNull(message = "状態を選んでください") ReservationStatus status,
			@NotNull(message = VERSION_REQUIRED) Integer version) {
	}

}
