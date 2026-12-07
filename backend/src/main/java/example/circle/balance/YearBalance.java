package example.circle.balance;

import java.util.List;

/**
 * 年の収支（E-6・D-10）。1〜12 月の表と、年の合計。carryIn は 1 月の前月からの繰越、carryOut は 12 月の翌月への繰越
 * （初期残高が未登録の時、また、その月が初期残高の月より前の時は null。使い始めの年は、1 月の繰越が null になりうる。
 * 「未登録」かどうかは openingRegistered で見分ける）。
 * unpaidCount・unpaidAmount は、12 か月の未払い（延べの人数と金額）の合計。参考の数字で、income・net・繰越には入らない（D-61）。
 */
public record YearBalance(int year, boolean openingRegistered, List<MonthBalance> months, long income, long expense,
		long net, Long carryIn, Long carryOut, int unpaidCount, long unpaidAmount) {

	public YearBalance {
		months = List.copyOf(months);
	}

}
