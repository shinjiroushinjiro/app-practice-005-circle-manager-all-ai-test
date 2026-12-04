package example.circle.member;

/**
 * メンバーの状態（M-2）。在籍 ⇔ 休止は行き来でき、退会は戻せない。
 */
public enum MemberStatus {

	/** 在籍 */
	ACTIVE,
	/** 休止 */
	PAUSED,
	/** 退会（戻せない。再入会は新しいメンバーとして登録） */
	LEFT;

	/** この状態から next へ変えてよいか */
	public boolean canChangeTo(MemberStatus next) {
		return this != LEFT && this != next;
	}

}
