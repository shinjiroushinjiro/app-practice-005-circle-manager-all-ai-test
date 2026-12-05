package example.circle.notice;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import example.circle.common.TimeConfig;
import example.circle.fee.FeeService;

/**
 * 「気をつけること」の帯の API（H-2、#41）。
 * GET /api/notices … 先月と今月の会費の未払いの人数（会費のタブと同じ数え方。F-3・D-6）
 */
@RestController
public class NoticeController {

	static final String UNPAID_FEES = "UNPAID_FEES";

	private final FeeService fees;

	private final Clock clock;

	public NoticeController(FeeService fees, Clock clock) {
		this.fees = fees;
		this.clock = clock;
	}

	@GetMapping("/api/notices")
	public Notices notices() {
		LocalDate today = TimeConfig.today(clock);
		YearMonth thisMonth = YearMonth.from(today);
		List<Notices.Item> items = new ArrayList<>();
		// 先月 → 今月の順（古い未払いを先に）
		for (YearMonth month : List.of(thisMonth.minusMonths(1), thisMonth)) {
			int unpaid = fees.month(month).unpaidCount();
			if (unpaid > 0) {
				items.add(new Notices.Item(UNPAID_FEES, month, unpaid));
			}
		}
		return new Notices(today, items);
	}

}
