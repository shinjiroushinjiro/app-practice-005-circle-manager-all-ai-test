package example.circle.activity;

import java.time.Clock;
import java.time.LocalTime;
import java.time.YearMonth;
import java.util.List;
import java.util.Optional;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.ApiException;
import example.circle.common.TimeConfig;

/**
 * 活動と出欠の決まり（要件定義書 2.3・4.3・5.2）を守る所。
 */
@Service
public class ActivityService {

	private static final String WHAT = "活動";

	private final ActivityRepository activities;

	private final AttendanceRepository attendances;

	private final Clock clock;

	public ActivityService(ActivityRepository activities, AttendanceRepository attendances, Clock clock) {
		this.activities = activities;
		this.attendances = attendances;
		this.clock = clock;
	}

	@Transactional(readOnly = true)
	public List<Activity> listMonth(YearMonth month) {
		return activities.findBetween(month.atDay(1), month.atEndOfMonth());
	}

	@Transactional(readOnly = true)
	public Optional<Activity> next() {
		return activities.findNext(TimeConfig.today(clock));
	}

	@Transactional(readOnly = true)
	public ActivityDetail get(long id) {
		Activity a = activities.findById(id).orElseThrow(() -> ApiException.notFound(WHAT));
		return new ActivityDetail(a, attendances.listForActivity(id));
	}

	/** 追加すると、その時点で在籍の人が全員「参加予定」になる（A-2） */
	@Transactional
	public ActivityDetail create(ActivityRequests.Create req) {
		checkTimes(req.startTime(), req.endTime());
		attendances.lockTargets();
		long id = activities.insert(req.heldOn(), req.startTime(), req.endTime(), req.category(), req.title(),
				contentOf(req.content()));
		attendances.insertForNewActivity(id, req.heldOn());
		return get(id);
	}

	/** 直しても、対象者は変えない（日付を変えても。D-17） */
	@Transactional
	public ActivityDetail update(long id, ActivityRequests.Update req) {
		checkTimes(req.startTime(), req.endTime());
		Activity before = activities.findById(id).orElseThrow(() -> ApiException.notFound(WHAT));
		// 過ぎた活動を先の日付へ動かすと、消せてしまう（4.3）。過去の記録を守るため、日付だけは変えさせない
		if (before.heldOn().isBefore(TimeConfig.today(clock)) && !before.heldOn().equals(req.heldOn())) {
			throw ApiException.invalidField("heldOn", "過ぎた活動の日付は変えられません");
		}
		int n = activities.update(id, req.version(), req.heldOn(), req.startTime(), req.endTime(), req.category(),
				req.title(), contentOf(req.content()));
		if (n == 0) {
			throw whyNotChanged(id);
		}
		return get(id);
	}

	/** 中止の印（A-5）。消さずに残す */
	@Transactional
	public ActivityDetail changeCancelled(long id, ActivityRequests.ChangeCancelled req) {
		if (activities.updateCancelled(id, req.version(), req.cancelled()) == 0) {
			throw whyNotChanged(id);
		}
		return get(id);
	}

	/** 本当に消す。まだ来ていない活動だけ（4.3）。出欠も一緒に消える */
	@Transactional
	public void delete(long id, int version) {
		Activity a = activities.findById(id).orElseThrow(() -> ApiException.notFound(WHAT));
		if (a.heldOn().isBefore(TimeConfig.today(clock))) {
			throw ApiException.rule("過ぎた活動は消せません。中止の印を付けてください");
		}
		int deleted;
		try {
			deleted = activities.delete(id, version);
		}
		catch (DataIntegrityViolationException e) {
			// 予約がある活動は、DB の外部キーが消させない（予約は消さずに残す。D-42）
			throw ApiException.rule("予約があるので消せません。中止にしてください");
		}
		if (deleted == 0) {
			throw whyNotChanged(id);
		}
	}

	/** 欠席の付け外し（A-3）。中止の活動と、対象者でない人は断る（5.2） */
	@Transactional
	public ActivityDetail changeAbsent(long id, long memberId, boolean absent) {
		// 中止と同時に押されても、中止の活動の出欠が変わらないよう、行に鍵を掛けてから読む（5.2）
		boolean cancelled = activities.lockAndReadCancelled(id).orElseThrow(() -> ApiException.notFound(WHAT));
		if (cancelled) {
			throw ApiException.rule("中止の活動の出欠は変えられません（中止を外せば変えられます）");
		}
		if (attendances.setAbsent(id, memberId, absent) == 0) {
			throw ApiException.rule("この人は、この活動の対象ではありません（休止・退会したか、入会日より前の活動です）。読み直してください");
		}
		return get(id);
	}

	/** 時刻は 15 分ごと、終了は開始より後（2.10） */
	private static void checkTimes(LocalTime start, LocalTime end) {
		if (!onQuarter(start)) {
			throw ApiException.invalidField("startTime", "時刻は 15 分ごとにしてください");
		}
		if (!onQuarter(end)) {
			throw ApiException.invalidField("endTime", "時刻は 15 分ごとにしてください");
		}
		if (!end.isAfter(start)) {
			throw ApiException.invalidField("endTime", "終了は開始より後にしてください");
		}
	}

	private static boolean onQuarter(LocalTime t) {
		return t.getMinute() % 15 == 0 && t.getSecond() == 0 && t.getNano() == 0;
	}

	private ApiException whyNotChanged(long id) {
		return activities.findById(id).isPresent() ? ApiException.stale() : ApiException.notFound(WHAT);
	}

	private static String contentOf(String content) {
		return content == null ? "" : content;
	}

}
