package example.circle.common;

import java.util.Map;

/**
 * 断ったときに画面へ返す形。fieldErrors は「どの欄が、なぜ」だけ（欄の近くに赤で出すため。5.1）。
 */
public record ApiError(String code, String message, Map<String, String> fieldErrors) {

	public ApiError {
		fieldErrors = fieldErrors == null ? Map.of() : Map.copyOf(fieldErrors);
	}

}
