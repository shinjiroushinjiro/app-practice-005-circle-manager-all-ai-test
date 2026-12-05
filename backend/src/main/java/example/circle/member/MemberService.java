package example.circle.member;

import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import example.circle.activity.AttendanceRepository;
import example.circle.common.ApiException;
import example.circle.common.TimeConfig;

/**
 * メンバーの決まり（要件定義書 2.2・4.3）を守る所。
 * メンバーが変わったら、まだ来ていない活動の対象者も直す（A-6・D-14〜D-16）。過去の活動は変えない。
 */
@Service
public class MemberService {

	private static final String WHAT = "メンバー";

	private static final int MIN_YEAR = 2000;

	private static final int MAX_YEAR = 2100;

	private final MemberRepository repository;

	private final AttendanceRepository attendances;

	private final Clock clock;

	public MemberService(MemberRepository repository, AttendanceRepository attendances, Clock clock) {
		this.repository = repository;
		this.attendances = attendances;
		this.clock = clock;
	}

	@Transactional(readOnly = true)
	public List<Member> list(Set<MemberStatus> statuses) {
		if (statuses == null || statuses.isEmpty()) {
			return repository.findAll();
		}
		return repository.findByStatuses(statuses);
	}

	@Transactional(readOnly = true)
	public Member get(long id) {
		return repository.findById(id).orElseThrow(() -> ApiException.notFound(WHAT));
	}

	/** 参加状況（A-8）。年は 2000〜2100 年（入力の間違いを早く断る） */
	@Transactional(readOnly = true)
	public Participation participation(long id, int year) {
		if (year < MIN_YEAR || year > MAX_YEAR) {
			throw ApiException.invalidField("year", "年は " + MIN_YEAR + "〜" + MAX_YEAR + " で指定してください");
		}
		Member member = get(id); // 居なければ「見つからない」
		Map<Integer, Participation.Month> found = new HashMap<>();
		repository.participationByMonth(id, year).forEach(m -> found.put(m.month(), m));
		List<Participation.Month> months = new ArrayList<>();
		int attended = 0;
		int target = 0;
		for (int month = 1; month <= 12; month++) {
			Participation.Month m = found.getOrDefault(month, new Participation.Month(month, 0, 0));
			months.add(m);
			attended += m.attended();
			target += m.target();
		}
		// 最後の出席と、数えた日（今日）も同じ返事に入れ、表と食い違わないようにする（レビューの指摘）
		return new Participation(id, year, months, attended, target, member.lastAttendedOn(), today());
	}

	@Transactional
	public Member create(MemberRequests.Create req) {
		attendances.lockTargets(); // 活動の追加と同時でも、対象者が抜けないように（#30）
		Member created = repository.insert(req.name(), req.joinedOn(), memoOf(req.memo()));
		// 新しい人は在籍。まだ来ていない活動（入会日以降）の対象に足す
		attendances.addFutureForMember(created.id(), today());
		return created;
	}

	@Transactional
	public Member update(long id, MemberRequests.Update req) {
		attendances.lockTargets();
		Member saved = repository.update(id, req.version(), req.name(), req.joinedOn(), memoOf(req.memo()))
			.orElseThrow(() -> whyNotChanged(id));
		// 入会日が変わったら、まだ来ていない活動の対象を合わせる（在籍の人だけ）
		if (saved.status() == MemberStatus.ACTIVE) {
			attendances.removeFutureBeforeJoined(id, today());
			attendances.addFutureForMember(id, today());
		}
		return saved;
	}

	@Transactional
	public Member changeStatus(long id, MemberRequests.ChangeStatus req) {
		Member current = get(id);
		if (current.version() != req.version()) {
			throw ApiException.stale();
		}
		if (current.status() == MemberStatus.LEFT) {
			throw ApiException.rule("退会した人は戻せません。再入会は新しいメンバーとして追加してください");
		}
		if (!current.status().canChangeTo(req.status())) {
			throw ApiException.rule("すでにその状態です");
		}
		// 読んだ後に他で変わっていたら、ここで空になる（同時の操作）
		attendances.lockTargets();
		Member saved = repository.updateStatus(id, req.version(), req.status()).orElseThrow(() -> whyNotChanged(id));
		if (saved.status() == MemberStatus.ACTIVE) {
			attendances.addFutureForMember(id, today());
		}
		else {
			attendances.removeFutureForMember(id, today());
		}
		return saved;
	}

	/**
	 * 本当に消す。記録（出欠・会費）が 1 つも無い人だけ（4.3）。
	 * まだ来ていない活動の「参加予定」は記録に数えず、先に外す（D-18）。
	 * 過去の出欠や会費がある人は、外部キーで DB が断るので、それを理由つきの断りに変える（全部を元に戻す）。
	 */
	@Transactional
	public void delete(long id, int version) {
		int deleted;
		attendances.lockTargets();
		try {
			attendances.removeFutureForMember(id, today());
			deleted = repository.delete(id, version);
		}
		catch (DataIntegrityViolationException e) {
			throw ApiException.rule("出欠や会費の記録がある人は消せません。退会にしてください");
		}
		if (deleted == 0) {
			throw whyNotChanged(id);
		}
	}

	/** 直せなかった理由: 無ければ「見つからない」、あれば「古い画面」 */
	private ApiException whyNotChanged(long id) {
		return repository.findById(id).isPresent() ? ApiException.stale() : ApiException.notFound(WHAT);
	}

	private LocalDate today() {
		return TimeConfig.today(clock);
	}

	private static String memoOf(String memo) {
		return memo == null ? "" : memo;
	}

}
