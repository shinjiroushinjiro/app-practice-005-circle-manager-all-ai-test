package example.circle.common;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 「今日」は日本の時刻（Asia/Tokyo）で決める（要件定義書 2.11）。パソコンの時刻の設定に左右されない。
 */
@Configuration(proxyBeanMethods = false)
public class TimeConfig {

	public static final ZoneId ZONE = ZoneId.of("Asia/Tokyo");

	@Bean
	Clock clock() {
		return Clock.system(ZONE);
	}

	/** 今日（日本） */
	public static LocalDate today(Clock clock) {
		return LocalDate.now(clock.withZone(ZONE));
	}

}
