package example.circle.balance;

import java.time.YearMonth;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 収支の API（#83）。
 * GET /api/balance/month?month=2026-12 … 月の収支と繰越（E-5）
 * GET /api/balance/year?year=2026 … 年の収支（E-6）
 */
@RestController
@RequestMapping("/api/balance")
public class SummaryController {

	private final SummaryService service;

	public SummaryController(SummaryService service) {
		this.service = service;
	}

	@GetMapping("/month")
	public MonthBalance month(@RequestParam YearMonth month) {
		return service.month(month);
	}

	@GetMapping("/year")
	public YearBalance year(@RequestParam int year) {
		return service.year(year);
	}

}
