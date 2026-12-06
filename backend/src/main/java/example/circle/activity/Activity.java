package example.circle.activity;

import java.time.LocalDate;
import java.time.LocalTime;

/**
 * 画面に返す活動。人数（A-4）も一緒に返す。
 * targetCount = 対象者、absentCount = 欠席、attendingCount = 出席予定（対象者 − 欠席。D-3）。
 * taskCount = 準備タスクの数、openTaskCount = そのうち未完了（左の一覧の「準備 残り」。T-3・D-27）
 */
public record Activity(long id, LocalDate heldOn, LocalTime startTime, LocalTime endTime, ActivityCategory category,
		String title, String content, boolean cancelled, int version, int targetCount, int absentCount,
		int attendingCount, int taskCount, int openTaskCount) {
}
