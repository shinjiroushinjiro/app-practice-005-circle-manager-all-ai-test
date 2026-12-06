package example.circle.task;

/**
 * 準備タスク（T-1）。項目は内容だけ。期限は持たず、活動の日を期限とみなす（#13）。
 */
public record PrepTask(long id, long activityId, String content, boolean done, int version) {
}
