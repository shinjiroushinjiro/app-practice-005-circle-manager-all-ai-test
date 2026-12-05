package example.circle.notice;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.TimeConfig;
import example.circle.fee.FeeService;

/**
 * 「気をつけること」（H-2、#41）を集める所。
 * 全部を 1 つの「今日」と、同じ時点のデータで数える（0 時をまたいだり、途中の保存が混ざったりしても食い違わない。レビューの指摘）。
 */
@Service
public class NoticeService {

	static final String UNPAID_FEES = "UNPAID_FEES";

	private final FeeService fees;

	private final Clock clock;

	public NoticeService(FeeService fees, Clock clock) {
		this.fees = fees;
		this.clock = clock;
	}

	/** 先月と今月の会費の未払いの人数（会費のタブと同じ数え方。F-3・D-6）。0 人の月は入れない */
	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public Notices notices() {
		LocalDate today = TimeConfig.today(clock);
		YearMonth thisMonth = YearMonth.from(today);
		List<Notices.Item> items = new ArrayList<>();
		// 先月 → 今月の順（古い未払いを先に）
		for (YearMonth month : List.of(thisMonth.minusMonths(1), thisMonth)) {
			int unpaid = fees.month(month, today).unpaidCount();
			if (unpaid > 0) {
				items.add(new Notices.Item(UNPAID_FEES, month, unpaid));
			}
		}
		return new Notices(today, items);
	}

}
