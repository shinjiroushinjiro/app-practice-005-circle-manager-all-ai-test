package example.circle.activity;

import java.util.List;

import example.circle.member.MemberStatus;

/**
 * 活動と、その出欠の表（A-2〜A-4）。
 */
public record ActivityDetail(Activity activity, List<Attendance> attendances) {

	public ActivityDetail {
		attendances = List.copyOf(attendances);
	}

	/** 出欠の 1 行。memberStatus は今の状態（過去の活動では、休止・退会した人も残る。A-6） */
	public record Attendance(long memberId, String name, MemberStatus memberStatus, boolean absent) {
	}

}
