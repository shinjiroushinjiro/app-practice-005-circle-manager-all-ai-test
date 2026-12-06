package example.circle.balance;

import java.time.YearMonth;

/**
 * 初期残高（E-4・D-11・D-56）。登録するまでは registered = false で、ほかの欄は null（0 円とはみなさない）。
 */
public record OpeningBalance(boolean registered, YearMonth startMonth, Integer amount, Integer version) {

	public static OpeningBalance none() {
		return new OpeningBalance(false, null, null, null);
	}

	public static OpeningBalance of(YearMonth startMonth, int amount, int version) {
		return new OpeningBalance(true, startMonth, amount, version);
	}

}
