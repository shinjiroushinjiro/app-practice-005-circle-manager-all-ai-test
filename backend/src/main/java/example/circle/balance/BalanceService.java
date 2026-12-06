package example.circle.balance;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Optional;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.ApiException;

/** 経費と初期残高の決まり（要件定義書 2.8・D-11・D-54〜D-57）を守る所 */
@Service
public class BalanceService {

	private static final int MIN_YEAR = 2000;

	private static final int MAX_YEAR = 2100;

	private static final String WHAT = "経費";

	private final BalanceRepository repository;

	public BalanceService(BalanceRepository repository) {
		this.repository = repository;
	}

	@Transactional(readOnly = true)
	public List<Expense> listMonth(YearMonth month) {
		if (month.getYear() < MIN_YEAR || month.getYear() > MAX_YEAR) {
			throw ApiException.invalidField("month", "年は " + MIN_YEAR + "〜" + MAX_YEAR + " で指定してください");
		}
		return repository.listMonth(month);
	}

	/**
	 * 経費を登録する。予約を添えた時（E-2）は、確定の予約だけ。同じ予約の経費がすでにあれば、確かめた印が無い限り断る（D-57）。
	 */
	@Transactional
	public Expense create(BalanceRequests.Create req) {
		checkDate(req.spentOn());
		if (req.reservationId() != null) {
			String status = repository.reservationStatusForUpdate(req.reservationId())
				.orElseThrow(() -> ApiException.notFound("予約"));
			if (!"CONFIRMED".equals(status)) {
				throw ApiException.rule("確定した予約だけ、経費に入れられます。読み直してください");
			}
			if (!Boolean.TRUE.equals(req.confirmDuplicate()) && repository.hasExpenseForReservation(req.reservationId())) {
				throw new ApiException(HttpStatus.CONFLICT, "DUPLICATE_EXPENSE",
						"この予約は、もう経費に入れてあります。もう 1 件入れてよければ、確かめてから保存してください");
			}
		}
		return repository.insert(req.reservationId(), req.spentOn(), req.category(), req.amount(), memo(req.memo()));
	}

	@Transactional
	public Expense update(long id, BalanceRequests.Update req) {
		checkDate(req.spentOn());
		return repository.update(id, req.spentOn(), req.category(), req.amount(), memo(req.memo()), req.version())
			.orElseThrow(() -> repository.find(id).isEmpty() ? ApiException.notFound(WHAT) : ApiException.stale());
	}

	@Transactional
	public void delete(long id) {
		if (!repository.delete(id)) {
			throw ApiException.notFound(WHAT);
		}
	}

	@Transactional(readOnly = true)
	public OpeningBalance opening() {
		return repository.opening();
	}

	@Transactional
	public OpeningBalance register(BalanceRequests.Register req) {
		checkOpeningMonth(req.startMonth());
		if (!repository.insertOpening(req.startMonth(), req.amount())) {
			throw ApiException.rule("初期残高は、もう登録されています。読み直してください");
		}
		return repository.opening();
	}

	@Transactional
	public OpeningBalance changeOpening(BalanceRequests.ChangeOpening req) {
		checkOpeningMonth(req.startMonth());
		return repository.updateOpening(req.startMonth(), req.amount(), req.version())
			.orElseThrow(() -> repository.opening().registered() ? ApiException.stale() : ApiException.notFound("初期残高"));
	}

	/** 初期残高の月より前の日付の経費は不可（D-11）。残高が未登録なら、日付は問わない（D-55） */
	private void checkDate(LocalDate on) {
		if (on.getYear() < MIN_YEAR || on.getYear() > MAX_YEAR) {
			throw ApiException.invalidField("spentOn", "日付は " + MIN_YEAR + "〜" + MAX_YEAR + " 年にしてください");
		}
		repository.lockOpeningCheck(); // 初期残高の変更と同時でも、順に確かめる（鍵は取引の終わりまで）
		OpeningBalance opening = repository.opening();
		if (opening.registered() && on.isBefore(opening.startMonth().atDay(1))) {
			throw ApiException.invalidField("spentOn", "初期残高の月（" + label(opening.startMonth()) + "）より前の日付は入れられません");
		}
	}

	/** 使い始めた月が、すでにある記録の一番古い月より後だと、その記録が「その月より前」になるので断る（D-55） */
	private void checkOpeningMonth(YearMonth month) {
		if (month.getYear() < MIN_YEAR || month.getYear() > MAX_YEAR) {
			throw ApiException.invalidField("startMonth", "年は " + MIN_YEAR + "〜" + MAX_YEAR + " で指定してください");
		}
		repository.lockOpeningCheck();
		Optional<LocalDate> earliest = repository.earliestRecord();
		if (earliest.isPresent() && earliest.get().isBefore(month.atDay(1))) {
			throw ApiException.invalidField("startMonth", label(YearMonth.from(earliest.get()))
					+ " に、すでに会費か経費の記録があります。その月以前を使い始めの月にしてください");
		}
	}

	private static String label(YearMonth m) {
		return m.getYear() + "年" + m.getMonthValue() + "月";
	}

	private static String memo(String memo) {
		return memo == null ? "" : memo.strip();
	}

}
