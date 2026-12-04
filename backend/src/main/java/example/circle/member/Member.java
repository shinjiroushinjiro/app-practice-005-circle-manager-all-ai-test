package example.circle.member;

import java.time.LocalDate;

/**
 * 画面に返すメンバー。
 * lastAttendedOn（最後に出席した日。M-4）は、出欠の表を作る「活動と出欠」の PR で入れる。今は常に null。
 */
public record Member(long id, String name, LocalDate joinedOn, MemberStatus status, String memo, int version,
		LocalDate lastAttendedOn) {
}
