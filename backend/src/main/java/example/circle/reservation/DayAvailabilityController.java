package example.circle.reservation;

import java.time.LocalDate;
import java.util.List;

import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 日ごとの空きの表の API（R-8、D-50〜D-52）。
 * GET /api/venue/day?date=2026-12-09 … その日の、部屋ごとの予約・他団体の予約・利用不可日（1 回で返す）
 */
@RestController
public class DayAvailabilityController {

	private final ReservationRepository reservations;

	private final VenueRecordRepository records;

	public DayAvailabilityController(ReservationRepository reservations, VenueRecordRepository records) {
		this.reservations = reservations;
		this.records = records;
	}

	@GetMapping("/api/venue/day")
	@Transactional(readOnly = true)
	public DayAvailability day(@RequestParam LocalDate date) {
		List<Reservation> own = reservations.listActiveOn(date);
		List<OtherReservation> other = records.listOtherOn(date);
		List<ClosedDay> closed = records.listClosedOn(date);
		List<DayAvailability.RoomDay> rooms = reservations.rooms().stream()
			.map(room -> new DayAvailability.RoomDay(room,
					own.stream().filter(r -> r.roomId() == room.id()).toList(),
					other.stream().filter(o -> o.roomId() == room.id()).toList(),
					closed.stream().filter(c -> c.roomId() == null || c.roomId() == room.id()).toList()))
			.toList();
		return new DayAvailability(date, rooms);
	}

}
