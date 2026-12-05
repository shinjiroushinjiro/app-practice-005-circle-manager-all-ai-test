package example.circle.member;

import java.time.LocalDate;
import java.util.List;

/**
 * メンバーの 1 年分の参加状況（A-8・D-19・D-20）。months は 1〜12 月の 12 件（無い月は 0 回）。
 * lastAttendedOn（M-4）と asOf（数えた日 = サーバーの今日）も入れる。画面が表と最後の出席を 1 回の返事で出し、
 * 「長く休んでいる」印（D-21）も、サーバーが数えた日で決めるため（レビューの指摘）。
 */
public record Participation(long memberId, int year, List<Month> months, int attended, int target,
		LocalDate lastAttendedOn, LocalDate asOf) {

	public Participation {
		months = List.copyOf(months);
	}

	/** 1 か月分: 出席回数／対象回数 */
	public record Month(int month, int attended, int target) {
	}

}
