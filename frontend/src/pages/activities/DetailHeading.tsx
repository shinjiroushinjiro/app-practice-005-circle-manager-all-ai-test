import { CATEGORY_LABEL, hhmm, type Activity } from '../../api/activities';
import { formatDay } from '../../format';
import { isPast } from './isPast';

export function DetailHeading({ a }: { a: Activity }) {
  return (
    <h2 className="detail-title">
      {formatDay(a.heldOn)} {hhmm(a.startTime)}〜{hhmm(a.endTime)} {CATEGORY_LABEL[a.category]}「{a.title}」{' '}
      {a.cancelled && <span className="gray">（中止）</span>}
      {!a.cancelled && isPast(a) && <span className="gray">（過ぎた活動）</span>}
    </h2>
  );
}
