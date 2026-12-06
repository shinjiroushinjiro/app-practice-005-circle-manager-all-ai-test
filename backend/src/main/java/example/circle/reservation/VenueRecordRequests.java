package example.circle.reservation;

import java.time.LocalDate;
import java.time.LocalTime;

import jakarta.validation.constraints.NotNull;

/**
 * 他団体の予約・利用不可日の、画面から届く内容。時刻の決まりは ReservationService.checkTimes で、
 * 団体名・理由の長さは、前後の空白を取った後の長さで VenueRecordService が確かめる（画面と同じ数え方）。
 */
public final class VenueRecordRequests {

	static final int LABEL_MAX = 30;

	static final int REASON_MAX = 50;

	private VenueRecordRequests() {
	}

	/** 他団体の予約の登録（D-43） */
	public record CreateOther(@NotNull(message = "部屋を選んでください") Long roomId,
			@NotNull(message = "日付を入れてください") LocalDate reservedOn,
			@NotNull(message = "開始の時刻を入れてください") LocalTime startTime,
			@NotNull(message = "終了の時刻を入れてください") LocalTime endTime,
			String label) {
	}

	/** 他団体の予約を直す */
	public record UpdateOther(@NotNull(message = "部屋を選んでください") Long roomId,
			@NotNull(message = "日付を入れてください") LocalDate reservedOn,
			@NotNull(message = "開始の時刻を入れてください") LocalTime startTime,
			@NotNull(message = "終了の時刻を入れてください") LocalTime endTime,
			String label, @NotNull(message = ReservationRequests.VERSION_REQUIRED) Integer version) {
	}

	/** 利用不可日の登録（D-44）。roomId が空なら全部の部屋 */
	public record CreateClosedDay(Long roomId, @NotNull(message = "日付を入れてください") LocalDate closedOn,
			String reason) {
	}

}
