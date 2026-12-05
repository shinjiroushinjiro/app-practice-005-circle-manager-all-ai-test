package example.circle.fee;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

import example.circle.TestcontainersConfiguration;
import example.circle.common.ApiException;
import example.circle.common.TimeConfig;
import example.circle.member.MemberRequests;
import example.circle.member.MemberService;

/**
 * 会費の同時の操作のテスト（5.2、#38）。
 * 片方のトランザクションを、わざと終わる前に止めておき、もう片方が待つか・断られるかを見る。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class FeeConcurrencyTests {

	@Autowired
	FeeService feeService;

	@Autowired
	MemberService memberService;

	@Autowired
	TransactionTemplate tx;

	@Autowired
	JdbcClient jdbc;

	ExecutorService pool = Executors.newFixedThreadPool(2);

	LocalDate today;

	@BeforeEach
	void clean() {
		jdbc.sql("DELETE FROM fee_payments").update();
		jdbc.sql("UPDATE settings SET monthly_fee = 3000, version = 0").update();
		jdbc.sql("DELETE FROM attendances").update();
		jdbc.sql("DELETE FROM activities").update();
		jdbc.sql("DELETE FROM members").update();
		today = LocalDate.now(TimeConfig.ZONE);
	}

	@AfterEach
	void stop() {
		pool.shutdownNow();
	}

	@Test
	void 二つの画面で同じ人と月を同時に記録しても_一つだけ残る() throws Exception {
		long memberId = memberService.create(new MemberRequests.Create("架空 一郎", today.minusMonths(1), "")).id();
		FeeRequests.RecordPayment req = new FeeRequests.RecordPayment(memberId, YearMonth.from(today), today, 0);
		CountDownLatch recorded = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);

		// 1: 記録して、まだ確定しないで止まる
		Future<?> first = pool.submit(() -> tx.execute(s -> {
			feeService.recordPayment(req);
			recorded.countDown();
			await(release);
			return null;
		}));
		assertThat(recorded.await(10, TimeUnit.SECONDS)).isTrue();

		// 2: 同じ記録。1 の確定を待ち、重なりで断られるはず
		Future<?> second = pool.submit(() -> feeService.recordPayment(req));
		assertWaiting(second);

		release.countDown();
		first.get(10, TimeUnit.SECONDS);
		assertRejected(second, "もう記録されています");
		assertThat(jdbc.sql("SELECT count(*) FROM fee_payments").query(Long.class).single()).isEqualTo(1);
	}

	@Test
	void 記録の途中で月会費を変えると_記録が終わるのを待ち_記録は前の額のまま() throws Exception {
		long memberId = memberService.create(new MemberRequests.Create("架空 一郎", today.minusMonths(1), "")).id();
		CountDownLatch recorded = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);

		Future<?> record = pool.submit(() -> tx.execute(s -> {
			feeService.recordPayment(new FeeRequests.RecordPayment(memberId, YearMonth.from(today), today, 0));
			recorded.countDown();
			await(release);
			return null;
		}));
		assertThat(recorded.await(10, TimeUnit.SECONDS)).isTrue();

		Future<FeeSettings> change = pool.submit(() -> feeService.updateSettings(new FeeRequests.UpdateSettings(4000, 0)));
		assertWaiting(change);

		release.countDown();
		record.get(10, TimeUnit.SECONDS);
		assertThat(change.get(10, TimeUnit.SECONDS).monthlyFee()).isEqualTo(4000);
		assertThat(jdbc.sql("SELECT amount FROM fee_payments").query(Integer.class).single()).isEqualTo(3000);
	}

	private static void assertRejected(Future<?> f, String message) throws Exception {
		try {
			f.get(10, TimeUnit.SECONDS);
			throw new AssertionError("断られるはず");
		}
		catch (ExecutionException e) {
			assertThat(e.getCause()).isInstanceOf(ApiException.class).hasMessageContaining(message);
		}
	}

	/** 0.5 秒たっても終わらない（相手を待っている）ことを確かめる */
	private static void assertWaiting(Future<?> f) throws Exception {
		try {
			f.get(500, TimeUnit.MILLISECONDS);
			throw new AssertionError("相手の確定を待たずに終わった（追い越した）");
		}
		catch (TimeoutException expected) {
			// 待っている
		}
	}

	private static void await(CountDownLatch latch) {
		try {
			if (!latch.await(10, TimeUnit.SECONDS)) {
				throw new IllegalStateException("待ちすぎ");
			}
		}
		catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw new IllegalStateException(e);
		}
	}

}
