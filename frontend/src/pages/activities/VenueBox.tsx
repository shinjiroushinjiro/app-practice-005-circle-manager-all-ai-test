// 活動の詳細にある「会場」の箱（読むだけ・折りたたみ。要件定義書 2.7、D-9、#68）。
// 予約を作る・直すのは会場のタブ。ここでは、この活動の予約の様子を見せ、会場のタブへ移る入口を置く。
import { useEffect, useRef, useState } from 'react';
import { hhmm, type Activity } from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { listActivityReservations, type Reservation } from '../../api/reservations';
import { formatDay, formatYen } from '../../format';
import { STATUS_LABEL, isActive } from '../venue/reservation';
import { Fold } from './Fold';

type Props = {
  activity: Activity;
  /** 増えると、読み直す（ほかのタブから戻った時など） */
  reloadSignal: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 会場のタブで、この活動の予約を開く */
  onOpenVenue: (activityId: number) => void;
};

const describe = (r: Reservation): string =>
  `${formatDay(r.reservedOn)} ${hhmm(r.startTime)}〜${hhmm(r.endTime)} ${r.roomName}・${STATUS_LABEL[r.status]}・${formatYen(r.fee)}`;

export function VenueBox({ activity, reloadSignal, open, onOpenChange, onOpenVenue }: Props) {
  const [list, setList] = useState<Reservation[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    listActivityReservations(activity.id).then(
      (data) => {
        if (mine !== seq.current) return;
        setList(data);
        setLoadError(null);
      },
      (e: unknown) => {
        if (mine === seq.current) setLoadError(e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);
      },
    );
    // 活動の日付・時刻を直した時も読み直す（予約とのずれの知らせ。R-7）
  }, [activity.id, activity.cancelled, activity.heldOn, activity.startTime, activity.endTime, reloadSignal, retry]);

  const activeOne = list?.find((r) => isActive(r.status));
  // 活動を中止にしたのに、有効な予約が残っている（D-9）。自動では変えない。見落とさないよう、閉じられない
  const cancelWarning = activity.cancelled && activeOne !== undefined;
  // 予約が、活動の日付・時刻とずれている（R-7・D-49）。予約は自動では変えない。見落とさないよう、閉じられない
  const mismatch = activeOne?.warnings.find((w) => w.type === 'SCHEDULE_MISMATCH');
  // ずれ以外の警告（重なり・利用不可日・部屋が小さい）は、箱の中に出す
  const otherWarnings = (activeOne?.warnings ?? []).filter((w) => w.type !== 'SCHEDULE_MISMATCH');
  const summary =
    list === null
      ? '（読み込み中）'
      : activeOne
        ? `: ${activeOne.roomName} ${STATUS_LABEL[activeOne.status]} ${formatYen(activeOne.fee)}`
        : list.length > 0
          ? `: 有効な予約はありません（${list.length} 件の記録）`
          : ': 予約はまだありません';
  const titleId = `venue-title-${activity.id}`;

  return (
    <section className="box" aria-labelledby={titleId}>
      <Fold
        title={`会場${summary}`}
        titleId={titleId}
        open={open}
        onOpenChange={onOpenChange}
        forceOpen={Boolean(loadError) || cancelWarning || mismatch !== undefined}
      >
        {loadError && (
          <div className="err" role="alert">
            会場の予約を読み込めませんでした: {loadError}{' '}
            <button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>
              もう一度読み込む
            </button>
          </div>
        )}
        {cancelWarning && (
          <div className="note warn" role="status">
            この活動は中止です。予約は自動では変わりません。施設へ連絡して、予約を「キャンセル」にしてください。
          </div>
        )}
        {mismatch && (
          <div className="note warn" role="status" data-testid="venue-mismatch">
            {mismatch.message.replace(/。$/, '')}。予約は自動では変わりません。施設へ連絡して、会場のタブで予約を直すか、別の予約を作ってください。
          </div>
        )}
        {otherWarnings.length > 0 && (
          <div className="note warn" role="status">
            <ul className="plain">
              {otherWarnings.map((w) => (
                <li key={`${w.type}-${w.message}`}>{w.message}</li>
              ))}
            </ul>
          </div>
        )}
        {list && list.length > 0 && (
          <ul className="plain">
            {list.map((r) => (
              <li key={r.id} className={isActive(r.status) ? '' : 'gray'}>
                {describe(r)}
              </li>
            ))}
          </ul>
        )}
        {list && list.length === 0 && <p className="gray">この活動の予約は、会場のタブで追加します。</p>}
        <button type="button" className="btn" onClick={() => onOpenVenue(activity.id)}>
          会場のタブで開く
        </button>
      </Fold>
    </section>
  );
}
