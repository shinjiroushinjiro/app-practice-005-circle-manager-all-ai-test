package example.circle.task;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.ApiException;

/**
 * 準備タスクの決まり（要件定義書 2.5・4.3・5.2・D-27〜D-30）を守る所。
 * 過ぎた活動・中止の活動のタスクも直せる（D-28）。どの操作も、返事は「その活動のタスク全部」（画面は丸ごと入れ替える）。
 */
@Service
public class PrepTaskService {

	/** 帯に出すのは、今日から何日後までの活動か（D-31） */
	static final int UPCOMING_DAYS = 7;

	private final PrepTaskRepository repository;

	public PrepTaskService(PrepTaskRepository repository) {
		this.repository = repository;
	}

	/** 活動が無い時も、空の一覧を返さず「見つからない」にする（他の画面で消された時に気づくため） */
	@Transactional(readOnly = true)
	public List<PrepTask> list(long activityId) {
		List<PrepTask> tasks = repository.listOfActivity(activityId);
		if (tasks.isEmpty() && !repository.activityExists(activityId)) {
			throw ApiException.notFound("活動");
		}
		return tasks;
	}

	/**
	 * 帯（H-2）に出す、近い活動の未完了の準備（D-31）。today から 7 日後まで（両方の日を含む）、中止でない活動だけ。
	 * 呼ぶ側のトランザクションの中で呼べば、会費の数と同じ時点のデータから作られる。
	 */
	@Transactional(readOnly = true)
	public List<PrepTaskRepository.OpenPrep> upcomingOpen(LocalDate today) {
		return repository.openPrepBetween(today, today.plusDays(UPCOMING_DAYS));
	}

	@Transactional
	public List<PrepTask> create(long activityId, PrepTaskRequests.Create req) {
		try {
			repository.insert(activityId, req.content());
		}
		catch (DataIntegrityViolationException e) {
			// 活動が、他の画面で消された
			throw ApiException.notFound("活動");
		}
		return repository.listOfActivity(activityId);
	}

	@Transactional
	public List<PrepTask> updateContent(long id, PrepTaskRequests.UpdateContent req) {
		return afterChange(id, () -> repository.updateContent(id, req.version(), req.content()));
	}

	@Transactional
	public List<PrepTask> changeDone(long id, PrepTaskRequests.ChangeDone req) {
		return afterChange(id, () -> repository.updateDone(id, req.version(), req.done()));
	}

	/** 本当に消す（確認は画面で出す。4.3）。版が合うときだけ */
	@Transactional
	public List<PrepTask> delete(long id, int version) {
		return afterChange(id, () -> repository.delete(id, version));
	}

	/** 版が合って変えられたら、その活動のタスク全部を返す。変えられなければ、古い画面か消された後か */
	private List<PrepTask> afterChange(long id, Supplier<Optional<Long>> change) {
		Long activityId = change.get().orElse(null);
		if (activityId == null) {
			throw repository.exists(id) ? ApiException.stale() : ApiException.notFound("準備タスク");
		}
		return repository.listOfActivity(activityId);
	}

}
