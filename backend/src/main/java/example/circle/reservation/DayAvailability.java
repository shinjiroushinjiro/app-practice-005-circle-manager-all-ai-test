package example.circle.reservation;

import java.time.LocalDate;
import java.util.List;

/**
 * 日ごとの空きの表のデータ（R-8、D-50〜D-52）。部屋ごとに、その日の自分たちの有効な予約・他団体の予約・
 * 利用不可日（全部の部屋のものも、その部屋のものも）を持つ。
 */
public record DayAvailability(LocalDate date, List<RoomDay> rooms) {

	public DayAvailability {
		rooms = List.copyOf(rooms);
	}

	public record RoomDay(Reservation.Room room, List<Reservation> own, List<OtherReservation> other,
			List<ClosedDay> closed) {

		public RoomDay {
			own = List.copyOf(own);
			other = List.copyOf(other);
			closed = List.copyOf(closed);
		}

	}

}
