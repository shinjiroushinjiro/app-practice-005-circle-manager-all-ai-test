package example.circle.activity;

import java.time.YearMonth;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

/**
 * 活動と出欠の API（#30）。
 * GET /api/activities?month=2026-12 … 月の一覧（人数つき）
 * GET /api/activities/next … 次の活動（無ければ 204）
 */
@RestController
@RequestMapping("/api/activities")
public class ActivityController {

	private final ActivityService service;

	public ActivityController(ActivityService service) {
		this.service = service;
	}

	@GetMapping
	public List<Activity> list(@RequestParam YearMonth month) {
		return service.listMonth(month);
	}

	@GetMapping("/next")
	public ResponseEntity<Activity> next() {
		return service.next().map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
	}

	@GetMapping("/{id}")
	public ActivityDetail get(@PathVariable long id) {
		return service.get(id);
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public ActivityDetail create(@Valid @RequestBody ActivityRequests.Create req) {
		return service.create(req);
	}

	@PutMapping("/{id}")
	public ActivityDetail update(@PathVariable long id, @Valid @RequestBody ActivityRequests.Update req) {
		return service.update(id, req);
	}

	@PutMapping("/{id}/cancelled")
	public ActivityDetail changeCancelled(@PathVariable long id,
			@Valid @RequestBody ActivityRequests.ChangeCancelled req) {
		return service.changeCancelled(id, req);
	}

	@PutMapping("/{id}/attendances/{memberId}")
	public ActivityDetail changeAbsent(@PathVariable long id, @PathVariable long memberId,
			@Valid @RequestBody ActivityRequests.ChangeAbsent req) {
		return service.changeAbsent(id, memberId, req.absent());
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable long id, @RequestParam int version) {
		service.delete(id, version);
	}

}
