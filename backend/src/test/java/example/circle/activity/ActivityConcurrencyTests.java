package example.circle.activity;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.concurrent.CountDownLatch;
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
 * 同時の操作のテスト（#30 のレビュー）。
 * 片方のトランザクションを、わざと終わる前に止めておき、もう片方が待つか（追い越さないか）を見る。
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class ActivityConcurrencyTests {

	@Autowired
	ActivityService activityService;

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
	void 活動の追加とメンバーの追加が重なっても_対象者が抜けない() throws Exception {
		CountDownLatch created = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);

		// 1: 活動を作り、まだ確定（コミット）しないで止まる
		Future<Long> activity = pool.submit(() -> tx.execute(s -> {
			long id = activityService.create(new ActivityRequests.Create(today.plusDays(7), LocalTime.of(19, 0),
					LocalTime.of(21, 0), ActivityCategory.READING, "架空の会", "")).activity().id();
			created.countDown();
			await(release);
			return id;
		}));
		assertThat(created.await(10, TimeUnit.SECONDS)).isTrue();

		// 2: その間にメンバーを足す。1 が終わるまで待つはず
		Future<Long> member = pool.submit(
				() -> memberService.create(new MemberRequests.Create("架空 同時", today.minusMonths(1), "")).id());
		assertWaiting(member);

		release.countDown();
		long activityId = activity.get(10, TimeUnit.SECONDS);
		long memberId = member.get(10, TimeUnit.SECONDS);
		assertThat(activityService.get(activityId).attendances()).extracting(ActivityDetail.Attendance::memberId)
			.containsExactly(memberId);
	}

	@Test
	void 欠席と中止が重なっても_中止の活動の出欠は変わらない() throws Exception {
		long memberId = memberService.create(new MemberRequests.Create("架空 一郎", today.minusMonths(1), "")).id();
		long activityId = activityService.create(new ActivityRequests.Create(today.plusDays(7), LocalTime.of(19, 0),
				LocalTime.of(21, 0), ActivityCategory.READING, "架空の会", "")).activity().id();
		CountDownLatch cancelled = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);

		// 1: 中止にして、まだ確定しないで止まる
		Future<?> cancel = pool.submit(() -> tx.execute(s -> {
			activityService.changeCancelled(activityId, new ActivityRequests.ChangeCancelled(true, 0));
			cancelled.countDown();
			await(release);
			return null;
		}));
		assertThat(cancelled.await(10, TimeUnit.SECONDS)).isTrue();

		// 2: その間に欠席を付ける。1 を待ってから、中止なので断るはず
		Future<?> absent = pool.submit(() -> activityService.changeAbsent(activityId, memberId, true));
		assertWaiting(absent);

		release.countDown();
		cancel.get(10, TimeUnit.SECONDS);
		try {
			absent.get(10, TimeUnit.SECONDS);
			throw new AssertionError("断られるはず");
		}
		catch (java.util.concurrent.ExecutionException e) {
			assertThat(e.getCause()).isInstanceOf(ApiException.class).hasMessageContaining("中止の活動");
		}
		assertThat(jdbc.sql("SELECT count(*) FROM attendances WHERE absent").query(Long.class).single()).isZero();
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
