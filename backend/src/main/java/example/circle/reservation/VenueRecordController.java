package example.circle.reservation;

import java.time.YearMonth;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

/**
 * 他団体の予約・利用不可日の API（#72）。
 * GET    /api/other-reservations?month=2026-12 … 月の他団体の予約
 * POST   /api/other-reservations               … 登録
 * PUT    /api/other-reservations/{id}          … 直す
 * DELETE /api/other-reservations/{id}?version= … 消す
 * GET    /api/closed-days?month=2026-12        … 月の利用不可日
 * POST   /api/closed-days                      … 登録
 * DELETE /api/closed-days/{id}?version=        … 消す
 */
@RestController
public class VenueRecordController {

	private final VenueRecordService service;

	public VenueRecordController(VenueRecordService service) {
		this.service = service;
	}

	@GetMapping("/api/other-reservations")
	public List<OtherReservation> listOther(@RequestParam YearMonth month) {
		return service.listOther(month);
	}

	@PostMapping("/api/other-reservations")
	@ResponseStatus(HttpStatus.CREATED)
	public OtherReservation createOther(@Valid @RequestBody VenueRecordRequests.CreateOther req) {
		return service.createOther(req);
	}

	@PutMapping("/api/other-reservations/{id}")
	public OtherReservation updateOther(@PathVariable long id, @Valid @RequestBody VenueRecordRequests.UpdateOther req) {
		return service.updateOther(id, req);
	}

	@DeleteMapping("/api/other-reservations/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void deleteOther(@PathVariable long id, @RequestParam int version) {
		service.deleteOther(id, version);
	}

	@GetMapping("/api/closed-days")
	public List<ClosedDay> listClosed(@RequestParam YearMonth month) {
		return service.listClosed(month);
	}

	@PostMapping("/api/closed-days")
	@ResponseStatus(HttpStatus.CREATED)
	public ClosedDay createClosed(@Valid @RequestBody VenueRecordRequests.CreateClosedDay req) {
		return service.createClosed(req);
	}

	@DeleteMapping("/api/closed-days/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void deleteClosed(@PathVariable long id, @RequestParam int version) {
		service.deleteClosed(id, version);
	}

}
