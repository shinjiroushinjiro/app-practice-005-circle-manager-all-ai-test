// 会場タブの左: 月の一覧（案 A。活動・メンバーのタブと同じ形）。
// 自分たちの予約・他団体の予約・施設の利用不可日を、日付と時刻の順に 1 つの一覧に並べる（#68・#72）。
import { hhmm } from '../../api/activities';
import { RoomTag } from '../../components/RoomTag';
import { formatDay, formatYen } from '../../format';
import { STATUS_LABEL, entryKey, isActive, type Entry } from './reservation';

type Props = {
  entries: Entry[] | null;
  listError: string | null;
  selectedKey: string | null;
  onSelect: (e: Entry) => void;
  onRetry: () => void;
};

function Line({ entry }: { entry: Entry }) {
  if (entry.kind === 'own') {
    const r = entry.item;
    return (
      <>
        <span className="item-title">
          {formatDay(r.reservedOn)} {hhmm(r.startTime)}〜{hhmm(r.endTime)} <RoomTag name={r.roomName} />
        </span>
        <small>
          {r.activityTitle}・<span className={`status status-${r.status}`}>{STATUS_LABEL[r.status]}</span>・
          {formatYen(r.fee)}
        </small>
      </>
    );
  }
  if (entry.kind === 'other') {
    const o = entry.item;
    return (
      <>
        <span className="item-title">
          {formatDay(o.reservedOn)} {hhmm(o.startTime)}〜{hhmm(o.endTime)} <RoomTag name={o.roomName} />
        </span>
        <small>
          <span className="status status-OTHER">他団体</span>
          {o.label ? `・${o.label}` : ''}
        </small>
      </>
    );
  }
  const c = entry.item;
  return (
    <>
      <span className="item-title">
        {formatDay(c.closedOn)} 終日 {c.roomName === null ? '全部の部屋' : <RoomTag name={c.roomName} />}
      </span>
      <small>
        <span className="status status-CLOSED">利用不可</span>
        {c.reason ? `・${c.reason}` : ''}
      </small>
    </>
  );
}

export function ReservationList({ entries, listError, selectedKey, onSelect, onRetry }: Props) {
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
  if (entries === null) return <p className="gray" style={{ padding: 10 }}>読み込み中…</p>;
  if (entries.length === 0) return <p className="gray" style={{ padding: 10 }}>この月の予約・利用不可日はありません</p>;
  return (
    <ul className="rows">
      {entries.map((e) => {
        const key = entryKey(e);
        const faded = e.kind === 'own' ? !isActive(e.item.status) : false;
        return (
          <li key={key}>
            <button
              type="button"
              className={`item${faded ? ' past' : ''}`}
              aria-current={key === selectedKey}
              onClick={() => onSelect(e)}
            >
              <Line entry={e} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
