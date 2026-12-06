package example.circle.task;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

/**
 * 準備タスクの API（#54）。返事は、どれも「その活動のタスク全部」。
 * GET    /api/activities/{id}/tasks          … 一覧
 * POST   /api/activities/{id}/tasks          … 追加（T-1）
 * PUT    /api/tasks/{id}                     … 内容を直す（T-1）
 * PUT    /api/tasks/{id}/done                … 完了・未完了（T-2）
 * DELETE /api/tasks/{id}?version=0           … 消す（T-1）
 */
@RestController
public class PrepTaskController {

	private final PrepTaskService service;

	public PrepTaskController(PrepTaskService service) {
		this.service = service;
	}

	@GetMapping("/api/activities/{activityId}/tasks")
	public List<PrepTask> list(@PathVariable long activityId) {
		return service.list(activityId);
	}

	@PostMapping("/api/activities/{activityId}/tasks")
	@ResponseStatus(HttpStatus.CREATED)
	public List<PrepTask> create(@PathVariable long activityId, @Valid @RequestBody PrepTaskRequests.Create req) {
		return service.create(activityId, req);
	}

	@PutMapping("/api/tasks/{id}")
	public List<PrepTask> updateContent(@PathVariable long id, @Valid @RequestBody PrepTaskRequests.UpdateContent req) {
		return service.updateContent(id, req);
	}

	@PutMapping("/api/tasks/{id}/done")
	public List<PrepTask> changeDone(@PathVariable long id, @Valid @RequestBody PrepTaskRequests.ChangeDone req) {
		return service.changeDone(id, req);
	}

	@DeleteMapping("/api/tasks/{id}")
	public List<PrepTask> delete(@PathVariable long id, @RequestParam int version) {
		return service.delete(id, version);
	}

}
