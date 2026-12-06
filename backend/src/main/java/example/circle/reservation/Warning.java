package example.circle.reservation;

/**
 * 予約の警告（R-5・D-45・D-46）。保存を止めない。type は画面が見分けるための決まった文字、message は画面に出す文。
 * type: CLOSED_DAY（利用不可日）・OTHER_OVERLAP（他団体と重なる）・OWN_OVERLAP（自分たちの別の予約と重なる）・TOO_SMALL（部屋が小さい）・
 * SCHEDULE_MISMATCH（活動の日付・時刻とずれている。R-7・D-49）
 */
public record Warning(String type, String message) {
}
