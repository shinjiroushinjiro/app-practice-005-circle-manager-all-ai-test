package example.circle.note;

import java.time.LocalDate;

/**
 * 活動メモ（N-1）と、前回の申し送り（N-2）。
 */
public record ActivityNote(long activityId, String content, String goodPoints, String improvements, String handover,
		int version) {

	/** 前回の申し送り（D-34）。申し送りの文と、元の活動の日付・題名 */
	public record Previous(long activityId, LocalDate heldOn, String title, String handover) {
	}

	/** 画面に返す形。note はまだ書いていなければ null、previous は前回が無ければ null */
	public record View(ActivityNote note, Previous previous) {
	}

}
