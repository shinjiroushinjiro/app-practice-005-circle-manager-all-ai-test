package example.circle.note;

import java.util.List;
import java.util.stream.Stream;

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

	static final int SEARCH_LIMIT = 50;

	static final int MAX_WORDS = 5;

	static final int MAX_QUERY_LENGTH = 100;

	private static final int SNIPPET_BEFORE = 15;

	private static final int SNIPPET_LENGTH = 50;

	/**
	 * メモを探す（N-3・D-36〜D-38）。q は空白（全角も）で区切った言葉で、全部を含むもの。category が null なら種類は問わない。
	 * 51 件読んで、50 件を超えたら truncated にする。
	 */
	@Transactional(readOnly = true)
	public NoteSearchResult search(String q, example.circle.activity.ActivityCategory category) {
		String text = q == null ? "" : q.strip();
		if (text.length() > MAX_QUERY_LENGTH) {
			throw ApiException.invalidField("q", "探す言葉は全部で " + MAX_QUERY_LENGTH + " 文字までです");
		}
		// 空白の決まりは画面（JavaScript の \s・trim）と合わせる: 全角の空白と、改行しない空白（U+00A0）も区切り
		List<String> words = Stream.of(text.split("[\\s\\u3000\\u00A0]+")).filter(w -> !w.isEmpty()).toList();
		if (words.size() > MAX_WORDS) {
			throw ApiException.invalidField("q", "言葉は " + MAX_WORDS + " 個までです");
		}
		List<ActivityNoteRepository.Row> rows = repository.search(words, category, SEARCH_LIMIT + 1);
		List<NoteSearchResult.Hit> hits = rows.stream().limit(SEARCH_LIMIT).map(r -> hit(r, words)).toList();
		return new NoteSearchResult(hits, rows.size() > SEARCH_LIMIT);
	}

	/** 一致した欄と前回の文を決める。最初の言葉が入っている最初の欄（申し送り・改善点・良かった点・内容・題名の順） */
	private static NoteSearchResult.Hit hit(ActivityNoteRepository.Row r, List<String> words) {
		String[][] fields = { { "handover", r.handover() }, { "improvements", r.improvements() },
				{ "goodPoints", r.goodPoints() }, { "content", r.content() }, { "title", r.title() } };
		String key = null;
		String value = null;
		String first = words.isEmpty() ? null : words.get(0);
		for (String[] f : fields) {
			if (f[1].isEmpty()) {
				continue;
			}
			if (first == null || indexOfIgnoreCase(f[1], first) >= 0) {
				key = f[0];
				value = f[1];
				break;
			}
		}
		if (key == null) { // 2 つ目以降の言葉だけが入っている場合など
			key = "content";
			value = r.content().isEmpty() ? r.title() : r.content();
			for (String[] f : fields) {
				if (!f[1].isEmpty()) {
					key = f[0];
					value = f[1];
					break;
				}
			}
		}
		return new NoteSearchResult.Hit(r.activityId(), r.heldOn(), r.title(), r.category(), key,
				snippet(value, first));
	}

	/** 大文字小文字を区別せずに探す。元の文字列の上で比べる（小文字にすると長さが変わる文字があるため） */
	static int indexOfIgnoreCase(String text, String word) {
		for (int i = 0; i + word.length() <= text.length(); i++) {
			if (text.regionMatches(true, i, word, 0, word.length())) {
				return i;
			}
		}
		return -1;
	}

	private static String snippet(String value, String word) {
		String flat = value.replaceAll("\\s+", " ");
		int at = word == null ? 0 : Math.max(0, indexOfIgnoreCase(flat, word));
		int start = Math.max(0, at - SNIPPET_BEFORE);
		int end = Math.min(flat.length(), start + SNIPPET_LENGTH);
		return (start > 0 ? "…" : "") + flat.substring(start, end) + (end < flat.length() ? "…" : "");
	}

	private ActivityNote.View view(long activityId, ActivityNote note) {
		return new ActivityNote.View(note, repository.findPrevious(activityId).orElse(null));
	}

	/** 版が合わなかった: メモがまだあれば古い画面、無ければ消された後 */
	private ApiException whyNotChanged(long activityId) {
		return repository.find(activityId).isPresent() ? ApiException.stale() : ApiException.notFound("メモ");
	}

}
