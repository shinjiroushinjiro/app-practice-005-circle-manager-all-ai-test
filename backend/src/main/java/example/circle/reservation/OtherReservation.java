package example.circle.reservation;

import java.time.LocalDate;
import java.time.LocalTime;

/**
 * 他団体の予約の記録（R-3、D-43）。空きを確かめるための記録で、活動にも状態にも料金にもひも付かない。
 * label は団体名やメモ（無ければ null）。
 */
public record OtherReservation(long id, long roomId, String roomName, LocalDate reservedOn, LocalTime startTime,
		LocalTime endTime, String label, int version) {
}
