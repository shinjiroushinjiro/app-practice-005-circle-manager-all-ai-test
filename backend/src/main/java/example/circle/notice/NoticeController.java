package example.circle.notice;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 「気をつけること」の帯の API（H-2、#41）。
 * GET /api/notices … 先月と今月の会費の未払いの人数。段階 2・3 で準備タスクと予約を足す
 */
@RestController
public class NoticeController {

	private final NoticeService service;

	public NoticeController(NoticeService service) {
		this.service = service;
	}

	@GetMapping("/api/notices")
	public Notices notices() {
		return service.notices();
	}

}
