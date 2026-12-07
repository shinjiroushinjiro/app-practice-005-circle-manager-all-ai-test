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
import example.circle.fee.FeeMonth;
import example.circle.fee.FeeService;
import example.circle.reservation.ReservationService;
import example.circle.task.PrepTaskRepository;
import example.circle.task.PrepTaskService;

/**
 * 「気をつけること」（H-2、#41）を集める所。
 * 全部を 1 つの「今日」と、同じ時点のデータで数える（0 時をまたいだり、途中の保存が混ざったりしても食い違わない。レビューの指摘）。
 */
@Service
public class NoticeService {

	private final FeeService fees;

	private final PrepTaskService tasks;

	private final ReservationService reservations;

	private final Clock clock;

	public NoticeService(FeeService fees, PrepTaskService tasks, ReservationService reservations, Clock clock) {
		this.fees = fees;
		this.tasks = tasks;
		this.reservations = reservations;
		this.clock = clock;
	}

	/**
	 * 近い活動の未完了の準備（D-31。日付の近い順）→ 先月と今月の会費の未払いの人数（会費のタブと同じ数え方。F-3・D-6）
	 * → 申請中のままの予約（D-53。1 つにまとめる）。0 件・0 人のものは入れない。
	 */
	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public Notices notices() {
		LocalDate today = TimeConfig.today(clock);
		YearMonth thisMonth = YearMonth.from(today);
		List<Notices.Item> items = new ArrayList<>();
		for (PrepTaskRepository.OpenPrep p : tasks.upcomingOpen(today)) {
			items.add(Notices.Item.upcomingPrep(p.activityId(), p.heldOn(), p.title(), p.openCount()));
		}
		// 先月 → 今月の順（古い未払いを先に）
		for (YearMonth month : List.of(thisMonth.minusMonths(1), thisMonth)) {
			FeeMonth fee = fees.month(month, today);
			if (fee.unpaidCount() > 0) {
				items.add(Notices.Item.unpaidFees(month, fee.unpaidCount(), fee.unpaidAmount()));
			}
		}
		// 申請中のままの予約（D-53）。1 つにまとめて、一番早い予約を添える
		reservations.pendingSummary()
			.ifPresent(p -> items.add(Notices.Item.pendingReservations(p.count(), p.activityId(), p.earliestOn(), p.activityTitle())));
		return new Notices(today, items);
	}

}
