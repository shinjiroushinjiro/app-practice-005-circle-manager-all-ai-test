// 会場タブの右: 施設の利用不可日（R-4、D-44）。全部の部屋、または 1 つの部屋。直すのは、消して入れ直す。#72
import { useEffect, useState } from 'react';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { createClosedDay, deleteClosedDay, type ClosedDay, type Room } from '../../api/reservations';
import { saveClass } from '../../components/DirtyNote';
import { FailureBar } from '../../components/FailureBar';
import { formatDay } from '../../format';
import { useShown } from './useShown';

export const REASON_MAX = 50;

type Props = {
  rooms: Room[];
  /** 見る・消す対象。新しく記録する時は null */
  item: ClosedDay | null;
  /** 記録・消した後（一覧を読み直し、結果を選ぶ）。消した時は null */
  onChanged: (saved: ClosedDay | null) => void;
  /** 返事の前に別の欄へ移っていた時（画面は戻さない）。失敗なら error、消したなら deletedId を渡す */
  onAway: (error: unknown, deletedId?: number, what?: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  /** 追加の欄の「リセット」（親が、欄を作り直す） */
  onReset: () => void;
};

type Errors = { roomId?: string; closedOn?: string; reason?: string };

export function ClosedPanel({ rooms, item, onChanged, onAway, onDirtyChange, onReset }: Props) {
  const shown = useShown();
  const [roomId, setRoomId] = useState(''); // 空は、全部の部屋
  const [closedOn, setClosedOn] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [bar, setBar] = useState<{ message: string; reload: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty = !item && (closedOn !== '' || reason !== '' || roomId !== '');
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setBar(null);
    try {
      await task();
    } catch (e) {
      if (!shown.current) {
        onAway(e, undefined, `${formatDay(item?.closedOn ?? closedOn)} の利用不可日`);
      } else if (e instanceof ApiFailure && e.kind === 'validation' && (e.fieldErrors.roomId || e.fieldErrors.closedOn || e.fieldErrors.reason)) {
        setErrors({ roomId: e.fieldErrors.roomId, closedOn: e.fieldErrors.closedOn, reason: e.fieldErrors.reason });
      } else {
        const stale = e instanceof ApiFailure && (e.kind === 'stale' || e.kind === 'notFound');
        setBar({ message: e instanceof ApiFailure ? e.message : NETWORK_MESSAGE, reload: stale });
      }
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const found: Errors = {};
    if (!closedOn) found.closedOn = '日付を入れてください';
    if (reason.trim().length > REASON_MAX) found.reason = `理由は ${REASON_MAX} 文字までにしてください`;
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    void run(async () => {
      const saved = await createClosedDay({ roomId: roomId === '' ? null : Number(roomId), closedOn, reason });
      if (shown.current) onChanged(saved);
      else onAway(null);
    });
  }

  function remove() {
    if (!item || !window.confirm('この利用不可日の記録を消します。元には戻せません。')) return;
    void run(async () => {
      await deleteClosedDay(item.id, item.version);
      if (shown.current) onChanged(null);
      else onAway(null, item.id);
    });
  }

  return (
    <>
      {bar && (
        <FailureBar
          message={bar.message}
          actionLabel={bar.reload ? '読み直す' : undefined}
          onAction={() => onChanged(null)}
          disabled={busy}
        />
      )}
      {item && <h2 className="detail-title">施設の利用不可日</h2>}
      {item ? (
        <>
          <p>
            {formatDay(item.closedOn)}・{item.roomName ?? '全部の部屋'}
            {item.reason ? `・${item.reason}` : ''}
          </p>
          <p className="gray fee-line">直す時は、消して入れ直してください。</p>
          <div className="actions">
            <button type="button" className="btn danger" disabled={busy} onClick={remove}>
              この記録を消す
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="inline-fields">
            <div>
              <label htmlFor="closed-closedOn">日付（必須）</label>
              <input
                id="closed-closedOn"
                type="date"
                disabled={busy}
                value={closedOn}
                aria-invalid={Boolean(errors.closedOn)}
                aria-describedby={errors.closedOn ? 'closed-closedOn-err' : undefined}
                onChange={(e) => setClosedOn(e.target.value)}
              />
              {errors.closedOn && (
                <div id="closed-closedOn-err" className="err">
                  {errors.closedOn}
                </div>
              )}
            </div>
            <div>
              <label htmlFor="closed-roomId">範囲</label>
              <select id="closed-roomId" disabled={busy} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                <option value="">全部の部屋</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}だけ
                  </option>
                ))}
              </select>
              {errors.roomId && <div className="err">{errors.roomId}</div>}
            </div>
          </div>
          <label htmlFor="closed-reason">理由（任意、{REASON_MAX} 文字まで）</label>
          <input
            id="closed-reason"
            className="name"
            disabled={busy}
            value={reason}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={errors.reason ? 'closed-reason-err' : undefined}
            onChange={(e) => setReason(e.target.value)}
          />
          {errors.reason && (
            <div id="closed-reason-err" className="err">
              {errors.reason}
            </div>
          )}
          <div className="actions">
            <button type="button" className={saveClass(dirty)} disabled={busy || !dirty} onClick={save}>
              追加する
            </button>
            {busy && <span className="gray">送っています…</span>}
            <button type="button" className="btn reset" disabled={busy || !dirty} onClick={onReset}>
              リセット
            </button>
          </div>
        </>
      )}
    </>
  );
}
