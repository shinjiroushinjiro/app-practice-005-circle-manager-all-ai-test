package example.circle.member;

import java.util.List;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

/**
 * メンバーの API（#19）。
 * GET /api/members?status=ACTIVE&status=PAUSED … 一覧（status を省くと全員）
 */
@RestController
@RequestMapping("/api/members")
public class MemberController {

	private final MemberService service;

	public MemberController(MemberService service) {
		this.service = service;
	}

	@GetMapping
	public List<Member> list(@RequestParam(name = "status", required = false) Set<MemberStatus> statuses) {
		return service.list(statuses);
	}

	@GetMapping("/{id}")
	public Member get(@PathVariable long id) {
		return service.get(id);
	}

	/** 参加状況（A-8）: GET /api/members/{id}/participation?year=2026 */
	@GetMapping("/{id}/participation")
	public Participation participation(@PathVariable long id, @RequestParam int year) {
		return service.participation(id, year);
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public Member create(@Valid @RequestBody MemberRequests.Create req) {
		return service.create(req);
	}

	@PutMapping("/{id}")
	public Member update(@PathVariable long id, @Valid @RequestBody MemberRequests.Update req) {
		return service.update(id, req);
	}

	@PutMapping("/{id}/status")
	public Member changeStatus(@PathVariable long id, @Valid @RequestBody MemberRequests.ChangeStatus req) {
		return service.changeStatus(id, req);
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable long id, @RequestParam int version) {
		service.delete(id, version);
	}

}
