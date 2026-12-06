package example.circle.note;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import example.circle.activity.ActivityCategory;

/**
 * メモを探す API（N-3・#60）。
 * GET /api/notes/search?q=言葉 言葉&category=READING … q・category は省いてよい
 */
@RestController
@RequestMapping("/api/notes/search")
public class NoteSearchController {

	private final ActivityNoteService service;

	public NoteSearchController(ActivityNoteService service) {
		this.service = service;
	}

	@GetMapping
	public NoteSearchResult search(@RequestParam(required = false) String q,
			@RequestParam(required = false) ActivityCategory category) {
		return service.search(q, category);
	}

}
