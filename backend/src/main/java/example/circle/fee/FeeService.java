package example.circle.fee;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import example.circle.balance.BalanceRepository;
import example.circle.balance.OpeningBalance;
import example.circle.common.ApiException;
import example.circle.common.TimeConfig;

/**
 * 月会費の決まり（要件定義書 2.4・D-4〜D-6・D-22・D-23）を守る所。
 */
@Service
public class FeeService {

	private static final int MIN_YEAR = 2000;

	private static final int MAX_YEAR = 2100;

	private final FeeRepository repository;

	private final Clock clock;

	private final BalanceRepository balance;

	public FeeService(FeeRepository repository, BalanceRepository balance, Clock clock) {
		this.repository = repository;
		this.balance = balance;
		this.clock = clock;
	}

	@Transactional(readOnly = true)
	public FeeSettings settings() {
		return repository.settings();
	}

	/** 月会費の額を変える（D-4）。変えた後の記録から効き、過去の記録の金額は変わらない（4.2） */
	@Transactional
	public FeeSettings updateSettings(FeeRequests.UpdateSettings req) {
		return repository.updateSettings(req.monthlyFee(), req.version()).orElseThrow(ApiException::stale);
	}

	/**
	 * 会費の月の表（F-3）。表の全部を同じ時点のデータから作る（読む途中で他の保存が混ざらない）。
	 */
	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public FeeMonth month(YearMonth month) {
		return month(month, today());
	}

	/**
	 * today の時点で数えた、会費の月の表。いくつかの月を同じ「今日」で数えるときに使う（「気をつけること」の帯。#41）。
	 * 呼ぶ側のトランザクションの中で呼べば、同じ時点のデータから作られる。
	 */
	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public FeeMonth month(YearMonth month, LocalDate today) {
		checkYear("month", month);
		FeeSettings settings = repository.settings();
		List<FeeMonth.Day> days = repository.activitiesOf(month);

		Map<Long, Map<Long, Boolean>> absentByMember = new HashMap<>(); // 人 → (活動 → 欠席か)
		for (FeeRepository.AttendanceRow t : repository.attendancesOf(month)) {
			absentByMember.computeIfAbsent(t.memberId(), k -> new HashMap<>()).put(t.activityId(), t.absent());
		}
		Map<Long, FeeMonth.Payment> payments = new HashMap<>();
		repository.paymentsOf(month).forEach(p -> payments.put(p.memberId(), p.payment()));

		List<FeeMonth.Row> rows = new ArrayList<>();
		int unpaid = 0;
		for (FeeRepository.MemberRow m : repository.membersOf(month)) {
			Map<Long, Boolean> absent = absentByMember.getOrDefault(m.id(), Map.of());
			List<FeeMonth.Cell> cells = days.stream().map(d -> cell(d, absent.get(d.id()), today)).toList();
			FeeMonth.Payment payment = payments.get(m.id());
			FeeMonth.FeeStatus fee = feeStatus(cells, payment);
			if (fee == FeeMonth.FeeStatus.UNPAID) {
				unpaid++;
			}
			rows.add(new FeeMonth.Row(m.id(), m.name(), m.status(), cells, fee, payment));
		}
		return new FeeMonth(month, settings.monthlyFee(), settings.version(), today, days, rows, unpaid,
				(long) unpaid * settings.monthlyFee());
	}

	/**
	 * 支払いの記録（F-1・F-2）。金額は設定の月会費で決める（画面からは受け取らない）。
	 * その月に出席も参加予定も無い人（集めない月）は断る（D-24。画面だけでなく、ここでも守る）。
	 */
	@Transactional
	public void recordPayment(FeeRequests.RecordPayment req) {
		checkYear("targetMonth", req.targetMonth());
		if (req.receivedOn().isAfter(today())) {
			throw ApiException.invalidField("receivedOn", "受け取った日に、先の日付は入れられません");
		}
		if (req.receivedOn().getYear() < MIN_YEAR) {
			throw ApiException.invalidField("receivedOn", "受け取った日は " + MIN_YEAR + " 年以降にしてください");
		}
		// 初期残高の月より前の日付は、残高と 2 重に数えるので断る（D-11。残高が未登録なら問わない）
		balance.lockOpeningCheck(); // 初期残高の変更と同時でも、順に確かめる
		OpeningBalance opening = balance.opening();
		if (opening.registered() && req.receivedOn().isBefore(opening.startMonth().atDay(1))) {
			throw ApiException.invalidField("receivedOn", "初期残高の月（" + opening.startMonth().getYear() + "年"
					+ opening.startMonth().getMonthValue() + "月）より前の日付は入れられません");
		}
		if (!repository.memberExists(req.memberId())) {
			throw ApiException.notFound("メンバー");
		}
		if (repository.countChargeable(req.memberId(), req.targetMonth()) == 0) {
			throw ApiException.rule("この人は " + req.targetMonth().getYear() + "年" + req.targetMonth().getMonthValue()
					+ "月に出席も参加予定もないので、会費を集めない月です。読み直してください");
		}
		// 記録が終わるまで、月会費を変えさせない（記録する金額と、確かめた版をそろえる）
		FeeSettings settings = repository.settingsForShare();
		if (settings.version() != req.feeVersion()) {
			throw new ApiException(HttpStatus.CONFLICT, "STALE", "月会費の設定が他の画面で変わりました（今は "
					+ String.format("%,d", settings.monthlyFee()) + " 円）。読み直してから、もう一度記録してください");
		}
		try {
			repository.insertPayment(req.memberId(), req.targetMonth(), req.receivedOn(), settings.monthlyFee());
		}
		catch (DuplicateKeyException e) {
			// 2 つの画面・2 度押し。同時に届いても、DB の決まりで 2 つ目が断られる（F-2・5.2）
			throw ApiException.rule("この人の " + req.targetMonth().getYear() + "年" + req.targetMonth().getMonthValue()
					+ "月の会費は、もう記録されています。読み直してください");
		}
		catch (DataIntegrityViolationException e) {
			// 確かめた後に、メンバーが他の画面で消された
			throw ApiException.notFound("メンバー");
		}
	}

	/** メンバーごとの支払いの履歴（F-5）。居なければ「見つからない」 */
	@Transactional(readOnly = true)
	public List<FeeRepository.MemberPayment> history(long memberId) {
		if (!repository.memberExists(memberId)) {
			throw ApiException.notFound("メンバー");
		}
		return repository.paymentsOfMember(memberId);
	}

	/**
	 * 間違えた支払いの記録を、本当に消す（F-6・4.3）。確認は画面で出す。
	 * 支払いは直さないので版の番号は持たない。2 つの画面で消したら、後の方は「見つからない」になる。
	 * 画面が見ている人（memberId）も合わせて確かめ、番号の打ち間違いで別の人の記録を消さない（レビューの指摘）。
	 */
	@Transactional
	public void deletePayment(long id, long memberId) {
		if (repository.deletePayment(id, memberId) == 0) {
			throw ApiException.notFound("支払いの記録");
		}
	}

	/** マス: 対象でない・中止・欠席・出席（日が過ぎた）・参加予定（今日か先。D-6） */
	private static FeeMonth.Cell cell(FeeMonth.Day day, Boolean absent, LocalDate today) {
		if (absent == null) {
			return FeeMonth.Cell.NONE;
		}
		if (day.cancelled()) {
			return FeeMonth.Cell.CANCELLED;
		}
		if (absent) {
			return FeeMonth.Cell.ABSENT;
		}
		return day.heldOn().isBefore(today) ? FeeMonth.Cell.PRESENT : FeeMonth.Cell.PLANNED;
	}

	/**
	 * 会費の状態。今の状態（休止・退会）は見ない: 出席した月は払う（D-22）、退会しても未払いは出し続ける（D-23）。
	 * 休止中の人は活動の対象にならないので、出席が無く「集めない」になる（3.2 の例 1 の C）。
	 */
	private static FeeMonth.FeeStatus feeStatus(List<FeeMonth.Cell> cells, FeeMonth.Payment payment) {
		if (payment != null) {
			return FeeMonth.FeeStatus.PAID;
		}
		if (cells.contains(FeeMonth.Cell.PRESENT)) {
			return FeeMonth.FeeStatus.UNPAID;
		}
		if (cells.contains(FeeMonth.Cell.PLANNED)) {
			return FeeMonth.FeeStatus.NOT_YET;
		}
		return FeeMonth.FeeStatus.NONE;
	}

	private static void checkYear(String field, YearMonth month) {
		if (month.getYear() < MIN_YEAR || month.getYear() > MAX_YEAR) {
			throw ApiException.invalidField(field, "年は " + MIN_YEAR + "〜" + MAX_YEAR + " で指定してください");
		}
	}

	private LocalDate today() {
		return TimeConfig.today(clock);
	}

}
