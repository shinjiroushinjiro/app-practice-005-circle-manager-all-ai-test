package example.circle.fee;

/**
 * 月会費の設定（D-4）。version は、2 つの画面で同時に直したときに気づくための番号（4.2）。
 */
public record FeeSettings(int monthlyFee, int version) {
}
