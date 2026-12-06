package example.circle.note;

import java.time.LocalDate;
import java.util.List;

import example.circle.activity.ActivityCategory;

/**
 * メモを探した結果（N-3・D-36〜D-38）。
 */
public record NoteSearchResult(List<Hit> hits, boolean truncated) {

	public NoteSearchResult {
		hits = List.copyOf(hits);
	}

	/** field は一致した欄（content・goodPoints・improvements・handover・title）。snippet はその前後の文 */
	public record Hit(long activityId, LocalDate heldOn, String title, ActivityCategory category, String field,
			String snippet) {
	}

}
