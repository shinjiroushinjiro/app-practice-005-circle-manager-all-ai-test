package example.circle.member;

import java.util.List;

/**
 * メンバーの 1 年分の参加状況（A-8・D-19・D-20）。months は 1〜12 月の 12 件（無い月は 0 回）。
 */
public record Participation(long memberId, int year, List<Month> months, int attended, int target) {

	/** 1 か月分: 出席回数／対象回数 */
	public record Month(int month, int attended, int target) {
	}

}
