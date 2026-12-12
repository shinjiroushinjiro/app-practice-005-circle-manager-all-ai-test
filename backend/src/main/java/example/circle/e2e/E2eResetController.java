package example.circle.e2e;

import java.time.LocalDate;

import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 画面の自動テストだけで使う「テスト用の DB を空にする」API（#30）。
 * e2e の設定（テスト専用の DB circle_app_e2e につなぐ）で起動した時だけ作られる。普段の設定では存在しない。
 * 過ぎた活動や過去の出欠は、決まりで画面からは消せないため、テストの片付けに使う。
 */
@RestController
@Profile("e2e")
public class E2eResetController {

	private final JdbcClient jdbc;

	public E2eResetController(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** 当日や過ぎた日の予約は API では作れない（D-72）ので、テストは先の日で作ってから、日付だけを移す */
	@PostMapping("/api/e2e/reservations/{id}/date")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void moveReservation(@PathVariable long id, @RequestParam LocalDate on) {
		jdbc.sql("UPDATE reservations SET reserved_on = :on WHERE id = :id").param("on", on).param("id", id).update();
	}

	@PostMapping("/api/e2e/reset")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	@Transactional
	public void reset() {
		jdbc.sql("DELETE FROM expenses").update(); // 予約を指す経費を、先に消す
		jdbc.sql("DELETE FROM opening_balance").update();
		jdbc.sql("DELETE FROM reservations").update(); // 予約がある活動は消せないので、先に消す
		jdbc.sql("DELETE FROM closed_days").update();
		jdbc.sql("DELETE FROM fee_payments").update();
		jdbc.sql("UPDATE settings SET monthly_fee = 3000, version = 0").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
	}

}
