package example.circle.note;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.ApiException;

/**
 * 活動メモの決まり（要件定義書 2.6・4.3・5.2・D-32〜D-35）を守る所。
 */
@Service
public class ActivityNoteService {

	private static final String ACTIVITY = "活動";

	private final ActivityNoteRepository repository;

	public ActivityNoteService(ActivityNoteRepository repository) {
		this.repository = repository;
	}

	/** メモと前回の申し送りを、同じ時点のデータから読む。活動が無ければ「見つからない」 */
	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public ActivityNote.View get(long activityId) {
		if (!repository.activityExists(activityId)) {
			throw ApiException.notFound(ACTIVITY);
		}
		return view(activityId, repository.find(activityId).orElse(null));
	}

	/**
	 * 保存。version が無ければ新しく書き、あれば直す（D-35）。4 つの欄のどれか 1 つは書く（D-32）。
	 * 新しく書く時に、もう書かれていたら断る（他の画面が先に書いた）。
	 */
	@Transactional
	public ActivityNote.View save(long activityId, ActivityNoteRequests.Save req) {
		if (req.content().isEmpty() && req.goodPoints().isEmpty() && req.improvements().isEmpty()
				&& req.handover().isEmpty()) {
			throw ApiException.invalidField("content", "どれか 1 つの欄に書いてください（メモを無くすなら「メモを消す」）");
		}
		ActivityNote saved;
		if (req.version() == null) {
			try {
				saved = repository.insert(activityId, req).orElseThrow(ApiException::stale);
			}
			catch (DataIntegrityViolationException e) {
				// 活動が、他の画面で消された
				throw ApiException.notFound(ACTIVITY);
			}
		}
		else {
			saved = repository.update(activityId, req.version(), req).orElseThrow(() -> whyNotChanged(activityId));
		}
		return view(activityId, saved);
	}

	/** 本当に消す（確認は画面で出す。4.3）。版が合うときだけ */
	@Transactional
	public void delete(long activityId, int version) {
		if (repository.delete(activityId, version) == 0) {
			throw whyNotChanged(activityId);
		}
	}

	private ActivityNote.View view(long activityId, ActivityNote note) {
		return new ActivityNote.View(note, repository.findPrevious(activityId).orElse(null));
	}

	/** 版が合わなかった: メモがまだあれば古い画面、無ければ消された後 */
	private ApiException whyNotChanged(long activityId) {
		return repository.find(activityId).isPresent() ? ApiException.stale() : ApiException.notFound("メモ");
	}

}
