package example.circle.member;

import java.util.List;
import java.util.Set;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.ApiException;

/**
 * メンバーの決まり（要件定義書 2.2・4.3）を守る所。
 */
@Service
public class MemberService {

	private static final String WHAT = "メンバー";

	private final MemberRepository repository;

	public MemberService(MemberRepository repository) {
		this.repository = repository;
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

	@Transactional
	public Member create(MemberRequests.Create req) {
		return repository.insert(req.name().strip(), req.joinedOn(), memoOf(req.memo()));
	}

	@Transactional
	public Member update(long id, MemberRequests.Update req) {
		return repository.update(id, req.version(), req.name().strip(), req.joinedOn(), memoOf(req.memo()))
			.orElseThrow(() -> whyNotChanged(id));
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
		return repository.updateStatus(id, req.version(), req.status()).orElseThrow(() -> whyNotChanged(id));
	}

	/**
	 * 本当に消す。記録（出欠・会費）が 1 つも無い人だけ（4.3）。
	 * 記録がある人は、出欠・会費の表の外部キーで DB が断るので、それを理由つきの断りに変える。
	 */
	@Transactional
	public void delete(long id, int version) {
		int deleted;
		try {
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

	private static String memoOf(String memo) {
		return memo == null ? "" : memo;
	}

}
