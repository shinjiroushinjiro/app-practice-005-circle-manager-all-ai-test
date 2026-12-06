package example.circle.reservation;

import java.time.LocalDate;
import java.time.LocalTime;

/**
 * 自分たちの予約（R-2）。部屋の名前と活動の題名は、画面に出すために一緒に返す。
 */
public record Reservation(long id, long roomId, String roomName, long activityId, String activityTitle,
		LocalDate reservedOn, LocalTime startTime, LocalTime endTime, ReservationStatus status, int fee, int version) {

	/** 部屋（R-1）。収容人数と 2 時間の料金 */
	public record Room(long id, String name, int capacity, int feePer2h) {
	}

}
