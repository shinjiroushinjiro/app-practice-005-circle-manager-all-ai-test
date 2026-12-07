package example.circle.fee;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

import example.circle.member.MemberStatus;

/**
 * 会費の月の表（F-3）。行はメンバー、列はその月の活動。
 * 行に出るのは、その月の活動の対象者になった人と、その月の支払いの記録がある人（退会した人も。D-23）。
 * asOf: サーバーが数えた日（今日）。「未払い」は、出席した活動の日が過ぎてから（D-6）。
 * unpaidAmount: 未払いの合計金額 = 未払いの人数 × 今の月会費（D-60）。
 */
public record FeeMonth(YearMonth month, int monthlyFee, int feeVersion, LocalDate asOf, List<Day> activities,
		List<Row> rows, int unpaidCount, long unpaidAmount) {

	public FeeMonth {
		activities = List.copyOf(activities);
		rows = List.copyOf(rows);
	}

	/** 列: その月の活動 */
	public record Day(long id, LocalDate heldOn, String title, boolean cancelled) {
	}

	/** 行: 1 人分。cells は activities と同じ並び（対象でない活動は NONE） */
	public record Row(long memberId, String name, MemberStatus memberStatus, List<Cell> cells, FeeStatus fee,
			Payment payment) {

		public Row {
			cells = List.copyOf(cells);
		}

	}

	/** 支払いの記録 */
	public record Payment(long id, LocalDate receivedOn, int amount) {
	}

	/** マスの中身 */
	public enum Cell {

		/** 対象でない */
		NONE,
		/** 出席（日が過ぎた） */
		PRESENT,
		/** 欠席 */
		ABSENT,
		/** 参加予定（今日か、先の活動） */
		PLANNED,
		/** 中止の活動 */
		CANCELLED

	}

	/** 会費の状態 */
	public enum FeeStatus {

		/** 払い済み */
		PAID,
		/** 未払い: 出席した活動の日が過ぎたのに、支払いの記録が無い（F-3・D-6） */
		UNPAID,
		/** まだ集める日が来ていない: 参加予定の活動（今日か先）がある */
		NOT_YET,
		/** 集めない: その月に 1 回も参加していない（欠席・中止だけ。3.2 の例 1） */
		NONE

	}

}
