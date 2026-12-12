package example.circle.reservation;

import java.time.YearMonth;
import java.util.List;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import example.circle.common.ApiException;

/**
 * 他団体の予約と施設の利用不可日（要件定義書 2.7、D-43・D-44）の決まりを守る所。
 */
@Service
public class VenueRecordService {

	private static final String OTHER = "他団体の予約";

	private static final String CLOSED = "利用不可日";

	private final VenueRecordRepository records;

	private final ReservationRepository reservations;

	public VenueRecordService(VenueRecordRepository records, ReservationRepository reservations) {
		this.records = records;
		this.reservations = reservations;
	}

	public List<OtherReservation> listOther(YearMonth month) {
		return records.listOther(month);
	}

	@Transactional
	public OtherReservation createOther(VenueRecordRequests.CreateOther req) {
		ReservationService.checkTimes(req.startTime(), req.endTime());
		requireRoom(req.roomId());
		reservations.lockRoom(req.roomId());
		long id = records.insertOther(req.roomId(), req.reservedOn(), req.startTime(), req.endTime(), cleanLabel(req.label()));
		ReservationService.requireFree(reservations, req.roomId(), req.reservedOn(), req.startTime(), req.endTime(), id);
		return getOther(id);
	}

	@Transactional
	public OtherReservation updateOther(long id, VenueRecordRequests.UpdateOther req) {
		ReservationService.checkTimes(req.startTime(), req.endTime());
		requireRoom(req.roomId());
		reservations.lockRoom(req.roomId());
		// 部屋・日・時刻を変えない直し（団体名やメモだけ）は、重なりを確かめない（前からある重なりの記録も、直せるように）
		boolean moved = records.findOther(id)
			.map(o -> o.roomId() != req.roomId() || !o.reservedOn().equals(req.reservedOn())
					|| !o.startTime().equals(req.startTime()) || !o.endTime().equals(req.endTime()))
			.orElse(true);
		int n = records.updateOther(id, req.version(), req.roomId(), req.reservedOn(), req.startTime(), req.endTime(),
				cleanLabel(req.label()));
		if (n == 0) {
			throw records.findOther(id).isPresent() ? ApiException.stale() : ApiException.notFound(OTHER);
		}
		if (moved) {
			ReservationService.requireFree(reservations, req.roomId(), req.reservedOn(), req.startTime(), req.endTime(), id);
		}
		return getOther(id);
	}

	@Transactional
	public void deleteOther(long id, int version) {
		if (records.deleteOther(id, version) == 0) {
			throw records.findOther(id).isPresent() ? ApiException.stale() : ApiException.notFound(OTHER);
		}
	}

	public List<ClosedDay> listClosed(YearMonth month) {
		return records.listClosed(month);
	}

	/** 登録（D-44）。room が空なら全部の部屋。同じ日・同じ範囲がもうあれば断る */
	@Transactional
	public ClosedDay createClosed(VenueRecordRequests.CreateClosedDay req) {
		if (req.roomId() != null) {
			requireRoom(req.roomId());
		}
		long id;
		try {
			id = records.insertClosed(req.roomId(), req.closedOn(), cleanReason(req.reason()));
		}
		catch (DuplicateKeyException e) {
			throw ApiException.rule("その日は、同じ範囲（全部の部屋、または同じ部屋）で、もう記録されています");
		}
		return records.findClosed(id).orElseThrow(() -> ApiException.notFound(CLOSED));
	}

	@Transactional
	public void deleteClosed(long id, int version) {
		if (records.deleteClosed(id, version) == 0) {
			throw records.findClosed(id).isPresent() ? ApiException.stale() : ApiException.notFound(CLOSED);
		}
	}

	private OtherReservation getOther(long id) {
		return records.findOther(id).orElseThrow(() -> ApiException.notFound(OTHER));
	}

	private void requireRoom(long roomId) {
		if (reservations.findRoom(roomId).isEmpty()) {
			throw ApiException.invalidField("roomId", "部屋を選び直してください");
		}
	}

	/** 前後の空白を取り、空なら「無し」（null）にする。長すぎれば、その欄の間違いとして断る（画面と同じ数え方） */
	private static String clean(String text, String field, int max, String message) {
		if (text == null) {
			return null;
		}
		String t = text.strip();
		if (t.codePointCount(0, t.length()) > max) {
			throw ApiException.invalidField(field, message);
		}
		return t.isEmpty() ? null : t;
	}

	private static String cleanLabel(String text) {
		return clean(text, "label", VenueRecordRequests.LABEL_MAX, "団体名・メモは 30 文字までにしてください");
	}

	private static String cleanReason(String text) {
		return clean(text, "reason", VenueRecordRequests.REASON_MAX, "理由は 50 文字までにしてください");
	}

}
