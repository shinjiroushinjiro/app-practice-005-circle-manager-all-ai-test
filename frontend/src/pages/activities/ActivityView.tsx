// 活動の内容を、読むだけの文字で見せる（#135）。直すときは「編集」で ActivityForm に切り替える。
import { CATEGORY_LABEL, hhmm, type Activity } from '../../api/activities';
import { formatDay } from '../../format';

export function ActivityView({ a }: { a: Activity }) {
  return (
    <dl className="activity-view">
      <dt>日付</dt>
      <dd>{formatDay(a.heldOn)}</dd>
      <dt>時間</dt>
      <dd>
        {hhmm(a.startTime)}〜{hhmm(a.endTime)}
      </dd>
      <dt>種類</dt>
      <dd>{CATEGORY_LABEL[a.category]}</dd>
      <dt>題名</dt>
      <dd>{a.title}</dd>
      <dt>内容</dt>
      <dd>{a.content || <span className="gray">（なし）</span>}</dd>
    </dl>
  );
}
