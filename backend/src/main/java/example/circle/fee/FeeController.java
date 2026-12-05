package example.circle.fee;

import java.time.YearMonth;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

/**
 * 月会費の API（#38）。
 * GET  /api/fees?month=2026-12 … 会費の月の表と未払い（F-3）
 * POST /api/fees/payments       … 支払いの記録（F-1・F-2）
 * GET・PUT /api/fees/settings   … 月会費の額（D-4）
 */
@RestController
@RequestMapping("/api/fees")
public class FeeController {

	private final FeeService service;

	public FeeController(FeeService service) {
		this.service = service;
	}

	@GetMapping
	public FeeMonth month(@RequestParam YearMonth month) {
		return service.month(month);
	}

	@PostMapping("/payments")
	@ResponseStatus(HttpStatus.CREATED)
	public FeeMonth recordPayment(@Valid @RequestBody FeeRequests.RecordPayment req) {
		service.recordPayment(req);
		// 返事は、記録した後のその月の表。表は月の読み込みと同じく、同じ時点のデータから作る（レビューの指摘）
		return service.month(req.targetMonth());
	}

	@GetMapping("/settings")
	public FeeSettings settings() {
		return service.settings();
	}

	@PutMapping("/settings")
	public FeeSettings updateSettings(@Valid @RequestBody FeeRequests.UpdateSettings req) {
		return service.updateSettings(req);
	}

}
