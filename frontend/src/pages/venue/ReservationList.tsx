// 会場タブの左: 月の予約の一覧（案 A。活動・メンバーのタブと同じ形）。#68
import type { Reservation } from '../../api/reservations';
import { formatDay, formatYen } from '../../format';
import { hhmm } from '../../api/activities';
import { STATUS_LABEL, isActive } from './reservation';

type Props = {
  list: Reservation[] | null;
  listError: string | null;
  selectedId: number | null;
  onSelect: (r: Reservation) => void;
  onRetry: () => void;
};

export function ReservationList({ list, listError, selectedId, onSelect, onRetry }: Props) {
  if (listError) {
    return (
      <div style={{ padding: 10 }}>
        <div className="err" role="alert">
          {listError}
        </div>
        <button type="button" className="btn" onClick={onRetry}>
          もう一度読み込む
        </button>
      </div>
    );
  }
  if (list === null) return <p className="gray" style={{ padding: 10 }}>読み込み中…</p>;
  if (list.length === 0) return <p className="gray" style={{ padding: 10 }}>この月の予約はありません</p>;
  return (
    <ul className="rows">
      {list.map((r) => (
        <li key={r.id}>
          <button
            type="button"
            className={`item${isActive(r.status) ? '' : ' past'}`}
            aria-current={r.id === selectedId}
            onClick={() => onSelect(r)}
          >
            <span className="item-title">
              {formatDay(r.reservedOn)} {hhmm(r.startTime)}〜{hhmm(r.endTime)} {r.roomName}
            </span>
            <small>
              {r.activityTitle}・<span className={`status status-${r.status}`}>{STATUS_LABEL[r.status]}</span>・
              {formatYen(r.fee)}
            </small>
          </button>
        </li>
      ))}
    </ul>
  );
}
