package example.circle.member;

import java.time.LocalDate;

/**
 * 画面に返すメンバー。
 * lastAttendedOn: 最後に出席した日（M-4・D-19）。まだ 1 回も出席していなければ null。
 */
public record Member(long id, String name, LocalDate joinedOn, MemberStatus status, String memo, int version,
		LocalDate lastAttendedOn) {
}
