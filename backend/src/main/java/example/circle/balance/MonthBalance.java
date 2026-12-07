package example.circle.balance;

import java.time.YearMonth;
import java.util.List;
import java.util.Map;

/**
 * 月の収支（E-5・D-13）。carryIn（前月からの繰越）と carryOut（翌月への繰越）は、初期残高が未登録の時と、
 * 初期残高の月より前の月は null（0 円とはしない）。net は「その月の差額」= 収入 − 支出。繰越がマイナスでも止めずに返す（D-12）。
 * expenseByCategory は、支出のある区分だけ（区分の決まった順）。
 * unpaidCount・unpaidAmount は、「その月に出席したのに、まだ受け取っていない会費」（会費のタブの未払いと同じ数え方。D-61）。
 * 参考の数字で、income・net・繰越には入らない（income は、実際に受け取った会費だけ。D-5・D-59）。
 */
public record MonthBalance(YearMonth month, boolean openingRegistered, Long carryIn, long income, long expense, long net,
		Long carryOut, List<CategoryAmount> expenseByCategory, int unpaidCount, long unpaidAmount) {

	public MonthBalance {
		expenseByCategory = List.copyOf(expenseByCategory);
	}

	public record CategoryAmount(ExpenseCategory category, long amount) {
	}

	static List<CategoryAmount> breakdown(Map<ExpenseCategory, Long> sums) {
		return java.util.Arrays.stream(ExpenseCategory.values())
			.filter(c -> sums.getOrDefault(c, 0L) > 0)
			.map(c -> new CategoryAmount(c, sums.get(c)))
			.toList();
	}

}
