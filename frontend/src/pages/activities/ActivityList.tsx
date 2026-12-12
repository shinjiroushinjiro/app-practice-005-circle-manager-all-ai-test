import { CATEGORY_LABEL, hhmm, type Activity } from '../../api/activities';
import { formatDay } from '../../format';
import { isPast } from './isPast';
import { prepLabel } from './prep';

type ListProps = {
  list: Activity[] | null;
  listError: string | null;
  selectedId: number | null;
  onSelect: (a: Activity) => void;
  onRetry: () => void;
};

export function ActivityList({ list, listError, selectedId, onSelect, onRetry }: ListProps) {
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
  if (list.length === 0) return <p className="gray" style={{ padding: 10 }}>この月の活動はありません</p>;
  return (
    <ul className="rows">
      {list.map((a) => (
        <li key={a.id}>
          <button
            type="button"
            className={`item${a.cancelled ? ' cancel' : isPast(a) ? ' past' : ''}`}
            aria-current={a.id === selectedId}
            onClick={() => onSelect(a)}
          >
            <span className="item-title">
              {formatDay(a.heldOn)} {hhmm(a.startTime)} {a.title}
            </span>
            <small>
              {a.cancelled
                ? '中止'
                : `${CATEGORY_LABEL[a.category]}・${isPast(a) ? '出席' : '出席予定'} ${a.attendingCount} 人／欠席 ${a.absentCount} 人${isPast(a) ? '・過ぎた' : ''}${prepLabel(a) ? `・${prepLabel(a)}` : ''}`}
            </small>
          </button>
        </li>
      ))}
    </ul>
  );
}
