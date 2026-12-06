package example.circle.balance;

import java.time.YearMonth;
import java.util.List;

import org.springframework.http.HttpStatus;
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
 * 経費と初期残高の API（#81）。
 * GET /api/expenses?month=2026-12 … その月の経費
 * POST /api/expenses・PUT・DELETE /api/expenses/{id} … 経費の登録・直す・消す（E-1・E-2）
 * GET・POST・PUT /api/opening-balance … 初期残高（E-4）
 */
@RestController
@RequestMapping("/api")
public class BalanceController {

	private final BalanceService service;

	public BalanceController(BalanceService service) {
		this.service = service;
	}

	@GetMapping("/expenses")
	public List<Expense> expenses(@RequestParam YearMonth month) {
		return service.listMonth(month);
	}

	@PostMapping("/expenses")
	@ResponseStatus(HttpStatus.CREATED)
	public Expense create(@Valid @RequestBody BalanceRequests.Create req) {
		return service.create(req);
	}

	@PutMapping("/expenses/{id}")
	public Expense update(@PathVariable long id, @Valid @RequestBody BalanceRequests.Update req) {
		return service.update(id, req);
	}

	@DeleteMapping("/expenses/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable long id) {
		service.delete(id);
	}

	@GetMapping("/opening-balance")
	public OpeningBalance opening() {
		return service.opening();
	}

	@PostMapping("/opening-balance")
	@ResponseStatus(HttpStatus.CREATED)
	public OpeningBalance register(@Valid @RequestBody BalanceRequests.Register req) {
		return service.register(req);
	}

	@PutMapping("/opening-balance")
	public OpeningBalance change(@Valid @RequestBody BalanceRequests.ChangeOpening req) {
		return service.changeOpening(req);
	}

}
