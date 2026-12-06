package example.circle.reservation;

import java.time.YearMonth;
import java.util.List;

import org.springframework.http.HttpStatus;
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
 * 会場予約の API（#68）。
 * GET  /api/rooms                          … 部屋の一覧（R-1）
 * GET  /api/reservations?month=2026-12     … 月の予約（自分たち）
 * GET  /api/activities/{id}/reservations   … 活動ごとの予約
 * POST /api/reservations                   … 登録（申請中で始まる）
 * POST /api/reservations/check             … 保存せずに、警告だけ問い合わせる（R-5）
 * PUT  /api/reservations/{id}              … 部屋・日付・時刻を直す
 * PUT  /api/reservations/{id}/status       … 状態を変える
 */
@RestController
public class ReservationController {

	private final ReservationService service;

	public ReservationController(ReservationService service) {
		this.service = service;
	}

	@GetMapping("/api/rooms")
	public List<Reservation.Room> rooms() {
		return service.rooms();
	}

	@GetMapping("/api/reservations")
	public List<Reservation> list(@RequestParam YearMonth month) {
		return service.listMonth(month);
	}

	@GetMapping("/api/activities/{activityId}/reservations")
	public List<Reservation> listByActivity(@PathVariable long activityId) {
		return service.listByActivity(activityId);
	}

	@PostMapping("/api/reservations")
	@ResponseStatus(HttpStatus.CREATED)
	public Reservation create(@Valid @RequestBody ReservationRequests.Create req) {
		return service.create(req);
	}

	/** 保存する前の警告の問い合わせ（D-45）。何も保存しない */
	@PostMapping("/api/reservations/check")
	public List<Warning> check(@Valid @RequestBody ReservationRequests.Check req) {
		return service.check(req);
	}

	@PutMapping("/api/reservations/{id}")
	public Reservation update(@PathVariable long id, @Valid @RequestBody ReservationRequests.Update req) {
		return service.update(id, req);
	}

	@PutMapping("/api/reservations/{id}/status")
	public Reservation changeStatus(@PathVariable long id, @Valid @RequestBody ReservationRequests.ChangeStatus req) {
		return service.changeStatus(id, req);
	}

}
