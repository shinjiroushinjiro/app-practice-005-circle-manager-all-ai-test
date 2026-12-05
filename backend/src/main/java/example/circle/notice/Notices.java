package example.circle.notice;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

/**
 * 「気をつけること」の帯（H-2）。asOf はサーバーが数えた日（今日）。
 * items は気をつけることがあるものだけ（0 人の月は入れない）。段階 2・3 で、準備タスクと予約を足す。
 */
public record Notices(LocalDate asOf, List<Item> items) {

	public Notices {
		items = List.copyOf(items);
	}

	/** 1 つの「気をつけること」。kind で見分ける（今は UNPAID_FEES = 会費の未払いだけ） */
	public record Item(String kind, YearMonth month, int count) {
	}

}
