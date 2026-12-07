package example.circle.notice;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

/**
 * 「気をつけること」の帯（H-2）。asOf はサーバーが数えた日（今日）。
 * items は気をつけることがあるものだけ（0 人の月は入れない）。
 */
public record Notices(LocalDate asOf, List<Item> items) {

	public Notices {
		items = List.copyOf(items);
	}

	/**
	 * 1 つの「気をつけること」。kind で見分け、種類ごとに使う欄が違う（使わない欄は null）。
	 * UNPAID_FEES = 会費の未払い（month・count・amount）、UPCOMING_PREP = 近い活動の未完了の準備（activityId・heldOn・title・count。D-31）、
	 * PENDING_RESERVATIONS = 申請中のままの予約（count = 申請中の数、activityId・title = 一番早い予約の活動、heldOn = その予約の日付。D-53）
	 */
	public record Item(String kind, YearMonth month, int count, Long amount, Long activityId, LocalDate heldOn,
			String title) {

		/** amount = 未払いの合計金額（円。D-60）。会費の未払いだけが使う */
		public static Item unpaidFees(YearMonth month, int count, long amount) {
			return new Item("UNPAID_FEES", month, count, amount, null, null, null);
		}

		public static Item pendingReservations(int count, long activityId, LocalDate earliestOn, String activityTitle) {
			return new Item("PENDING_RESERVATIONS", null, count, null, activityId, earliestOn, activityTitle);
		}

		public static Item upcomingPrep(long activityId, LocalDate heldOn, String title, int count) {
			return new Item("UPCOMING_PREP", null, count, null, activityId, heldOn, title);
		}

	}

}
