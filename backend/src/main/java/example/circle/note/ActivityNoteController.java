package example.circle.note;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

/**
 * 活動メモの API（#58）。活動ごとに 1 つ。
 * GET    /api/activities/{id}/note            … メモと前回の申し送り（N-1・N-2）。メモが無ければ note は null
 * PUT    /api/activities/{id}/note            … 保存（version が無ければ新しく書く）
 * DELETE /api/activities/{id}/note?version=0  … 消す
 */
@RestController
@RequestMapping("/api/activities/{activityId}/note")
public class ActivityNoteController {

	private final ActivityNoteService service;

	public ActivityNoteController(ActivityNoteService service) {
		this.service = service;
	}

	@GetMapping
	public ActivityNote.View get(@PathVariable long activityId) {
		return service.get(activityId);
	}

	@PutMapping
	public ActivityNote.View save(@PathVariable long activityId, @Valid @RequestBody ActivityNoteRequests.Save req) {
		return service.save(activityId, req);
	}

	@DeleteMapping
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable long activityId, @RequestParam int version) {
		service.delete(activityId, version);
	}

}
