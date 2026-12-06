package example.circle.balance;

import java.time.YearMonth;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.ApiException;

/**
 * 月・年の収支の計算（要件定義書 2.8・3.2 の例 3・4、D-5・D-12・D-13）。
 * 収入 = 受け取った日の月の会費、支出 = 日付の月の経費。
 * 翌月への繰越 = 前月からの繰越 + 収入 − 支出。初期残高の月の前月からの繰越は、初期残高の金額。
 */
@Service
public class SummaryService {

	private static final int MIN_YEAR = 2000;

	private static final int MAX_YEAR = 2100;

	private final BalanceRepository repository;

	public SummaryService(BalanceRepository repository) {
		this.repository = repository;
	}

	/** 月・年の画面が同じ時点のデータを見るよう、読み取り専用の 1 つの取引で読む */
	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public MonthBalance month(YearMonth month) {
		checkYear("month", month.getYear());
		return new Calc().month(month);
	}

	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public YearBalance year(int year) {
		checkYear("year", year);
		Calc calc = new Calc();
		List<MonthBalance> months = new ArrayList<>();
		long income = 0;
		long expense = 0;
		for (int m = 1; m <= 12; m++) {
			MonthBalance b = calc.month(YearMonth.of(year, m));
			months.add(b);
			income += b.income();
			expense += b.expense();
		}
		return new YearBalance(year, calc.opening.registered(), months, income, expense, income - expense,
				months.get(0).carryIn(), months.get(11).carryOut());
	}

	private static void checkYear(String field, int year) {
		if (year < MIN_YEAR || year > MAX_YEAR) {
			throw ApiException.invalidField(field, "年は " + MIN_YEAR + "〜" + MAX_YEAR + " で指定してください");
		}
	}

	/** 1 回の読み込みで集めた合計から、月ごとの繰越をたどる */
	private final class Calc {

		final OpeningBalance opening = repository.opening();

		final Map<YearMonth, Long> income = repository.incomeByMonth();

		final Map<YearMonth, Map<ExpenseCategory, Long>> expenses = repository.expenseByMonth();

		long expenseOf(YearMonth m) {
			return expenses.getOrDefault(m, Map.of()).values().stream().mapToLong(Long::longValue).sum();
		}

		/** 使い始めの月からたどった「前月からの繰越」。たどった月は覚えて、次の月は続きから数える（記録の無い月は差額 0 で、そのまま送る） */
		private final Map<YearMonth, Long> carries = new HashMap<>();

		long carryInOf(YearMonth month) {
			Long known = carries.get(month);
			if (known != null) {
				return known;
			}
			long carry = month.equals(opening.startMonth()) ? opening.amount()
					: carryInOf(month.minusMonths(1)) + income.getOrDefault(month.minusMonths(1), 0L)
							- expenseOf(month.minusMonths(1));
			carries.put(month, carry);
			return carry;
		}

		MonthBalance month(YearMonth month) {
			Map<ExpenseCategory, Long> byCategory = expenses.getOrDefault(month, new EnumMap<>(ExpenseCategory.class));
			long in = income.getOrDefault(month, 0L);
			long out = expenseOf(month);
			Long carryIn = null;
			Long carryOut = null;
			if (opening.registered() && !month.isBefore(opening.startMonth())) {
				long carry = carryInOf(month);
				carryIn = carry;
				carryOut = carry + in - out;
			}
			return new MonthBalance(month, opening.registered(), carryIn, in, out, in - out, carryOut,
					MonthBalance.breakdown(byCategory));
		}

	}

}
