package example.circle.balance;

import java.time.LocalDate;

/** 経費 1 件（E-1）。reservationId は「経費に入れる」で作った時だけ。version は 2 つの画面で同時に直した時に気づく番号 */
public record Expense(long id, Long reservationId, LocalDate spentOn, ExpenseCategory category, int amount, String memo,
		int version) {
}
