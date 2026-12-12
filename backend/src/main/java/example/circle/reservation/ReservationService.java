package example.circle.reservation;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.ApiException;
import example.circle.common.TimeConfig;

/**
 * 自分たちの予約の決まり（要件定義書 2.7・4.3・5.2、D-7・D-39〜D-41）を守る所。
 */
@Service
public class ReservationService {

	private static final String WHAT = "予約";

	private static final String ACTIVITY = "活動";

	private final ReservationRepository repository;

	private final Clock clock;

	public ReservationService(ReservationRepository repository, Clock clock) {
		this.repository = repository;
		this.clock = clock;
	}

	/** 自分たちの予約は、明日以降の日だけ取れる（当日は実際には取れない。D-72） */
	private void requireLaterDay(LocalDate on) {
		if (!on.isAfter(TimeConfig.today(clock))) {
			throw ApiException.invalidField("reservedOn", "当日と過ぎた日は、予約できません。明日以降の日にしてください");
		}
	}

	/** 申請中のままの予約の数と、一番早い予約（「気をつけること」の帯。H-2・D-53） */
	public Optional<ReservationRepository.PendingSummary> pendingSummary() {
		return repository.pendingSummary();
	}

	public List<Reservation.Room> rooms() {
		return repository.rooms();
	}

	@Transactional(readOnly = true)
	public List<Reservation> listMonth(YearMonth month) {
		return repository.listMonth(month).stream().map(this::withWarnings).toList();
	}

	/** 活動が無ければ「見つからない」（空の一覧と区別する） */
	// 活動の確認に FOR SHARE を使うので、読み取り専用の処理にはできない（DB が断る）
	@Transactional
	public List<Reservation> listByActivity(long activityId) {
		if (repository.activityCancelled(activityId).isEmpty()) {
			throw ApiException.notFound(ACTIVITY);
		}
		return repository.listByActivity(activityId).stream().map(this::withWarnings).toList();
	}

	/**
	 * 保存する前の問い合わせ（D-45）。保存はせず、同じ判定の警告だけ返す。
	 * excludeId は、直している予約の id（自分自身と重なりと数えないため。新しい予約なら空）。
	 */
	public List<Warning> check(ReservationRequests.Check req) {
		checkTimes(req.startTime(), req.endTime());
		Reservation.Room room = repository.findRoom(req.roomId()).orElseThrow(() -> invalidRoom());
		boolean cancelled = repository.activityCancelled(req.activityId()).orElseThrow(() -> ApiException.notFound(ACTIVITY));
		if (cancelled) {
			throw ApiException.rule("中止の活動には、予約を作れません（中止を外してください）");
		}
		return warnings(room, req.activityId(), req.reservedOn(), req.startTime(), req.endTime(),
				req.excludeId() == null ? -1L : req.excludeId());
	}

	/** 有効な予約（申請中・確定）にだけ警告を付ける。不可・キャンセルは部屋を押さえていない（D-47） */
	private Reservation withWarnings(Reservation r) {
		if (!r.status().isActive()) {
			return r;
		}
		Reservation.Room room = repository.findRoom(r.roomId()).orElseThrow(() -> invalidRoom());
		return r.withWarnings(warnings(room, r.activityId(), r.reservedOn(), r.startTime(), r.endTime(), r.id()));
	}

	/** 警告の判定（D-46〜D-48）。順番は、利用不可日・他団体・自分たち・部屋の大きさ */
	private List<Warning> warnings(Reservation.Room room, long activityId, LocalDate on, LocalTime start, LocalTime end,
			long excludeId) {
		List<Warning> list = new ArrayList<>();
		for (String reason : repository.closedReasons(room.id(), on)) {
			list.add(new Warning("CLOSED_DAY", "この日は利用不可日です" + (reason.isBlank() ? "" : "（" + reason + "）")));
		}
		for (ReservationRepository.Overlap o : repository.otherOverlaps(room.id(), on, start, end, excludeId)) {
			list.add(new Warning("OTHER_OVERLAP", "他団体の予約と重なっています（" + o.start() + "〜" + o.end()
					+ (o.label().isBlank() ? "" : " " + o.label()) + "）"));
		}
		for (ReservationRepository.Overlap o : repository.ownOverlaps(room.id(), on, start, end, excludeId)) {
			list.add(new Warning("OWN_OVERLAP", "自分たちの別の予約と重なっています（" + o.start() + "〜" + o.end() + " "
					+ o.label() + "）"));
		}
		int attending = repository.attendingCount(activityId);
		if (attending > room.capacity()) {
			list.add(new Warning("TOO_SMALL", "部屋が小さいです（収容 " + room.capacity() + " 人・出席予定 " + attending + " 人）"));
		}
		// R-7（D-49）: 活動の日付・時刻と、予約がずれている。予約は自動では直さない
		repository.activitySchedule(activityId)
			.filter(s -> !s.on().equals(on) || !s.start().equals(start) || !s.end().equals(end))
			.ifPresent(s -> list.add(new Warning("SCHEDULE_MISMATCH", "活動の日付・時刻とずれています（活動: " + DAY.format(s.on())
					+ " " + s.start() + "〜" + s.end() + "／予約: " + DAY.format(on) + " " + start + "〜" + end + "）")));
		return list;
	}

	private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("MM/dd");

	/** 登録（D-39）。中止の活動には作れない。有効な予約がもうあれば断る（D-41） */
	@Transactional
	public Reservation create(ReservationRequests.Create req) {
		checkTimes(req.startTime(), req.endTime());
		Reservation.Room room = repository.findRoom(req.roomId()).orElseThrow(() -> invalidRoom());
		boolean cancelled = repository.activityCancelled(req.activityId()).orElseThrow(() -> ApiException.notFound(ACTIVITY));
		if (cancelled) {
			throw ApiException.rule("中止の活動には、予約を作れません（中止を外してください）");
		}
		requireLaterDay(req.reservedOn());
		repository.lockRoom(room.id());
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
		requireFree(repository, room.id(), req.reservedOn(), req.startTime(), req.endTime(), id);
		return get(id);
	}

	/** 部屋・日付・時刻を直す（D-40）。申請中と確定だけ。料金は計算し直す */
	@Transactional
	public Reservation update(long id, ReservationRequests.Update req) {
		checkTimes(req.startTime(), req.endTime());
		Reservation.Room room = repository.findRoom(req.roomId()).orElseThrow(() -> invalidRoom());
		// 日を変える時だけ確かめる（当日になった予約の、時刻や部屋の直しは、できるまま）
		repository.find(id).filter(r -> !r.reservedOn().equals(req.reservedOn())).ifPresent(r -> requireLaterDay(req.reservedOn()));
		repository.lockRoom(room.id());
		int n = repository.update(id, req.version(), room.id(), req.reservedOn(), req.startTime(), req.endTime(),
				fee(room, req.startTime(), req.endTime()));
		if (n == 0) {
			throw whyNotChanged(id);
		}
		requireFree(repository, room.id(), req.reservedOn(), req.startTime(), req.endTime(), id);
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
		repository.lockRoom(current.roomId());
		if (repository.updateStatus(id, req.version(), current.status(), req.status()) == 0) {
			throw whyNotChanged(id);
		}
		// 前からある重なり（禁止する前の記録）は、確定にはできない。不可・キャンセルにはできる
		if (req.status().isActive()) {
			occupant(repository, current.roomId(), current.reservedOn(), current.startTime(), current.endTime(), id)
				.ifPresent(who -> {
					throw ApiException.rule("この部屋のその時間は、もう予約があるため、確定にできません（" + who + "）");
				});
		}
		return get(id);
	}

	/** 1 つの部屋の同じ時間は、1 組だけ（D-70）。重なる相手がいれば、開始の欄の間違いとして断る（保存は取り消される） */
	static void requireFree(ReservationRepository repository, long roomId, LocalDate on, LocalTime start, LocalTime end,
			long excludeId) {
		occupant(repository, roomId, on, start, end, excludeId).ifPresent(who -> {
			throw ApiException.invalidField("startTime", "この部屋のその時間は、もう予約があります（" + who + "）。時間か部屋を変えてください");
		});
	}

	/** その時間に重なる相手（他団体の予約が先、次に自分たちの有効な予約） */
	private static Optional<String> occupant(ReservationRepository repository, long roomId, LocalDate on, LocalTime start,
			LocalTime end, long excludeId) {
		return repository.otherOverlaps(roomId, on, start, end, excludeId)
			.stream()
			.findFirst()
			.map(o -> "他団体 " + o.start() + "〜" + o.end() + (o.label().isBlank() ? "" : " " + o.label()))
			.or(() -> repository.ownOverlaps(roomId, on, start, end, excludeId)
				.stream()
				.findFirst()
				.map(o -> "自分たち " + o.start() + "〜" + o.end() + " " + o.label()));
	}

	public Reservation get(long id) {
		return withWarnings(repository.find(id).orElseThrow(() -> ApiException.notFound(WHAT)));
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
	static void checkTimes(LocalTime start, LocalTime end) {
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
