package example.circle.reservation;

/**
 * 予約の状態（D-40）。申請中 → 確定・不可・キャンセル、確定 → キャンセル。不可・キャンセルからは戻せない。
 */
public enum ReservationStatus {

	PENDING, CONFIRMED, REJECTED, CANCELLED;

	/** 有効な予約（R-6・D-41）。1 つの活動に 1 つまで */
	public boolean isActive() {
		return this == PENDING || this == CONFIRMED;
	}

	/** 次の状態へ変えられるか（D-40） */
	public boolean canChangeTo(ReservationStatus next) {
		return switch (this) {
			case PENDING -> next == CONFIRMED || next == REJECTED || next == CANCELLED;
			case CONFIRMED -> next == CANCELLED;
			case REJECTED, CANCELLED -> false;
		};
	}

}
