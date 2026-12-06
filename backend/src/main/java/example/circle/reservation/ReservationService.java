package example.circle.reservation;

import java.time.Duration;
import java.time.LocalTime;
import java.time.YearMonth;
import java.util.List;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.ApiException;

/**
 * 自分たちの予約の決まり（要件定義書 2.7・4.3・5.2、D-7・D-39〜D-41）を守る所。
 */
@Service
public class ReservationService {

	private static final String WHAT = "予約";

	private static final String ACTIVITY = "活動";

	private final ReservationRepository repository;

	public ReservationService(ReservationRepository repository) {
		this.repository = repository;
	}

	public List<Reservation.Room> rooms() {
		return repository.rooms();
	}

	public List<Reservation> listMonth(YearMonth month) {
		return repository.listMonth(month);
	}

	/** 活動が無ければ「見つからない」（空の一覧と区別する） */
	public List<Reservation> listByActivity(long activityId) {
		if (repository.activityCancelled(activityId).isEmpty()) {
			throw ApiException.notFound(ACTIVITY);
		}
		return repository.listByActivity(activityId);
	}

	/** 登録（D-39）。中止の活動には作れない。有効な予約がもうあれば断る（D-41） */
	@Transactional
	public Reservation create(ReservationRequests.Create req) {
		checkTimes(req.startTime(), req.endTime());
		Reservation.Room room = repository.findRoom(req.roomId()).orElseThrow(() -> invalidRoom());
		boolean cancelled = repository.activityCancelled(req.activityId()).orElseThrow(() -> ApiException.notFound(ACTIVITY));
		if (cancelled) {
			throw ApiException.rule("中止の活動には、予約を作れません（中止を外してください）");
		}
		long id;
		try {
			id = repository.insert(req.activityId(), room.id(), req.reservedOn(), req.startTime(), req.endTime(),
					fee(room, req.startTime(), req.endTime()));
		}
		catch (DuplicateKeyException e) {
			throw ApiException.rule("この活動には、有効な予約（申請中・確定）がもうあります。読み直してください");
		}
		catch (DataIntegrityViolationException e) {
			throw ApiException.notFound(ACTIVITY); // 活動が、他の画面で消された
		}
		return get(id);
	}

	/** 部屋・日付・時刻を直す（D-40）。申請中と確定だけ。料金は計算し直す */
	@Transactional
	public Reservation update(long id, ReservationRequests.Update req) {
		checkTimes(req.startTime(), req.endTime());
		Reservation.Room room = repository.findRoom(req.roomId()).orElseThrow(() -> invalidRoom());
		int n = repository.update(id, req.version(), room.id(), req.reservedOn(), req.startTime(), req.endTime(),
				fee(room, req.startTime(), req.endTime()));
		if (n == 0) {
			throw whyNotChanged(id);
		}
		return get(id);
	}

	/** 状態を変える（D-40）。今の状態から変えられない変更は断る */
	@Transactional
	public Reservation changeStatus(long id, ReservationRequests.ChangeStatus req) {
		Reservation current = repository.find(id).orElseThrow(() -> ApiException.notFound(WHAT));
		if (current.version() != req.version()) {
			throw ApiException.stale();
		}
		if (!current.status().canChangeTo(req.status())) {
			throw ApiException.rule("この予約は、この状態には変えられません（不可・キャンセルからは戻せません）");
		}
		if (repository.updateStatus(id, req.version(), current.status(), req.status()) == 0) {
			throw whyNotChanged(id);
		}
		return get(id);
	}

	public Reservation get(long id) {
		return repository.find(id).orElseThrow(() -> ApiException.notFound(WHAT));
	}

	/**
	 * 料金（D-7）。2 時間ごと、2 時間に満たない分は 2 時間に切り上げる（例: 3 時間 → 4 時間分）。
	 */
	static int fee(Reservation.Room room, LocalTime start, LocalTime end) {
		long minutes = Duration.between(start, end).toMinutes();
		long units = (minutes + 119) / 120;
		return Math.toIntExact(units * room.feePer2h());
	}

	/** 時刻は 15 分ごと、終了は開始より後（2.10）。日はまたがない（終了が開始以前なら断る） */
	private static void checkTimes(LocalTime start, LocalTime end) {
		if (!onQuarter(start)) {
			throw ApiException.invalidField("startTime", "時刻は 15 分ごとにしてください");
		}
		if (!onQuarter(end)) {
			throw ApiException.invalidField("endTime", "時刻は 15 分ごとにしてください");
		}
		if (!end.isAfter(start)) {
			throw ApiException.invalidField("endTime", "終了は、開始より後にしてください");
		}
	}

	private static boolean onQuarter(LocalTime t) {
		return t.getMinute() % 15 == 0 && t.getSecond() == 0 && t.getNano() == 0;
	}

	private static ApiException invalidRoom() {
		return ApiException.invalidField("roomId", "部屋を選び直してください");
	}

	/** 変えられなかった理由: 予約が無ければ消された後、あれば版が古い、または申請中・確定でない */
	private ApiException whyNotChanged(long id) {
		return repository.find(id).map(r -> {
			if (!r.status().isActive()) {
				return ApiException.rule("不可・キャンセルの予約は、直せません");
			}
			return ApiException.stale();
		}).orElseGet(() -> ApiException.notFound(WHAT));
	}

}
