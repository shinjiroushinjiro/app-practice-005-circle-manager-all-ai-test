package example.circle.reservation;

import java.time.LocalDate;

/**
 * 施設の利用不可日（R-4、D-44）。roomId・roomName が空（null）なら、全部の部屋が使えない日。
 * reason は理由（無ければ null）。
 */
public record ClosedDay(long id, Long roomId, String roomName, LocalDate closedOn, String reason, int version) {
}
