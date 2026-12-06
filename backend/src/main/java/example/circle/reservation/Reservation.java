package example.circle.reservation;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

/**
 * 自分たちの予約（R-2）。部屋の名前と活動の題名は、画面に出すために一緒に返す。
 * expenseCount は、この予約から「経費に入れた」経費の数（キャンセルの前に知らせるため。4.3・#90）。
 * warnings は警告（R-5・D-45）。有効な予約（申請中・確定）だけに付き、不可・キャンセルは空。
 */
public record Reservation(long id, long roomId, String roomName, long activityId, String activityTitle,
		LocalDate reservedOn, LocalTime startTime, LocalTime endTime, ReservationStatus status, int fee, int version,
		int expenseCount, List<Warning> warnings) {

	public Reservation {
		warnings = List.copyOf(warnings);
	}

	public Reservation withWarnings(List<Warning> list) {
		return new Reservation(id, roomId, roomName, activityId, activityTitle, reservedOn, startTime, endTime, status, fee,
				version, expenseCount, list);
	}

	/** 部屋（R-1）。収容人数と 2 時間の料金 */
	public record Room(long id, String name, int capacity, int feePer2h) {
	}

}
