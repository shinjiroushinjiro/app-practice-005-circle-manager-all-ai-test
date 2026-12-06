package example.circle.notice;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

/**
 * 「気をつけること」の帯（H-2）。asOf はサーバーが数えた日（今日）。
 * items は気をつけることがあるものだけ（0 人の月は入れない）。段階 3 で、申請中の予約を足す。
 */
public record Notices(LocalDate asOf, List<Item> items) {

	public Notices {
		items = List.copyOf(items);
	}

	/**
	 * 1 つの「気をつけること」。kind で見分け、種類ごとに使う欄が違う（使わない欄は null）。
	 * UNPAID_FEES = 会費の未払い（month・count）、UPCOMING_PREP = 近い活動の未完了の準備（activityId・heldOn・title・count。D-31）
	 */
	public record Item(String kind, YearMonth month, int count, Long activityId, LocalDate heldOn, String title) {

		public static Item unpaidFees(YearMonth month, int count) {
			return new Item("UNPAID_FEES", month, count, null, null, null);
		}

		public static Item upcomingPrep(long activityId, LocalDate heldOn, String title, int count) {
			return new Item("UPCOMING_PREP", null, count, activityId, heldOn, title);
		}

	}

}
