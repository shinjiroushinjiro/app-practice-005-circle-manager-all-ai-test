// 会場タブの右: 他団体の予約の記録（R-3、D-43）。空きを確かめるための記録で、活動・状態・料金は無い。直す・消すができる。#72
import { useEffect, useRef, useState } from 'react';
import { hhmm } from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import {
  createOtherReservation,
  deleteOtherReservation,
  updateOtherReservation,
  type OtherReservation,
  type Room,
} from '../../api/reservations';
import { DirtyNote, saveClass } from '../../components/DirtyNote';
import { RoomSelectBox } from '../../components/RoomTag';
import { FailureBar } from '../../components/FailureBar';
import { formatDay } from '../../format';
import { emptyForm, sameForm, validateReservation, type ReservationErrors, type ReservationForm } from './reservation';
import { useShown } from './useShown';

export const LABEL_MAX = 30;

/** 表をなぞって決めた時間。nonce が変わるたびに、入力欄へ入れ直す（A5） */
export type OtherFill = { roomId: number; reservedOn: string; startTime: string; endTime: string; nonce: number };

type Props = {
  /** 表をなぞって決めた時間（開いた時点の物は入れない。開いた後に増えた時だけ入れる） */
  fill: OtherFill | null;
  rooms: Room[];
  /** 直す・消す対象。新しく記録する時は null */
  item: OtherReservation | null;
  /** 保存・消した後（一覧を読み直し、結果を選ぶ）。消した時は null */
  onChanged: (saved: OtherReservation | null) => void;
  /** 返事の前に別の欄へ移っていた時（画面は戻さない）。失敗なら error、直した・消したなら change を渡す */
  onAway: (error: unknown, change?: { id: number; saved: OtherReservation | null }, what?: string) => void;
  /** 書きかけがあるか（親が、移る前に確かめるために読む） */
  onDirtyChange: (dirty: boolean) => void;
  /** 送っている最中か（親が、表をなぞれないようにする。返事で欄が作り直され、選んだ時間が消えるため。#155） */
  onBusyChange: (busy: boolean) => void;
  /** 追加の欄の「リセット」（親が、欄を作り直す） */
  onReset: () => void;
};

type FormWithLabel = { form: ReservationForm; label: string };

const startOf = (item: OtherReservation | null): FormWithLabel =>
  item
    ? {
        form: { roomId: String(item.roomId), reservedOn: item.reservedOn, startTime: hhmm(item.startTime), endTime: hhmm(item.endTime) },
        label: item.label ?? '',
      }
    : { form: emptyForm(), label: '' };

export function OtherPanel({ fill, rooms, item, onChanged, onAway, onDirtyChange, onBusyChange, onReset }: Props) {
  const shown = useShown();
  const [base] = useState(() => startOf(item));
  const seenFill = useRef(fill?.nonce ?? 0);
  const [form, setForm] = useState(base.form);
  const [label, setLabel] = useState(base.label);
  const [errors, setErrors] = useState<ReservationErrors & { label?: string }>({});
  const [bar, setBar] = useState<{ message: string; reload: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!fill || fill.nonce === seenFill.current) return;
    seenFill.current = fill.nonce;
    setErrors({}); // 古い入力の間違いの文を残さない
    setBar(null);
    setForm((f) => ({ ...f, roomId: String(fill.roomId), reservedOn: fill.reservedOn, startTime: fill.startTime, endTime: fill.endTime }));
  }, [fill]);

  const pickedRoom = rooms.find((r) => String(r.id) === form.roomId);
  const dirty = !sameForm(form, base.form) || label !== base.label;
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false); // 送っている途中で別の欄へ移った時に、なぞれないまま残さない
  }, [busy, onBusyChange]);

  function fail(e: unknown) {
    if (e instanceof ApiFailure && e.kind === 'validation') {
      const next: ReservationErrors & { label?: string } = {};
      for (const k of ['roomId', 'reservedOn', 'startTime', 'endTime', 'label'] as const) {
        if (e.fieldErrors[k]) next[k] = e.fieldErrors[k];
      }
      if (Object.keys(next).length > 0) {
        setErrors(next);
        return;
      }
    }
    const stale = e instanceof ApiFailure && (e.kind === 'stale' || e.kind === 'notFound');
    setBar({ message: e instanceof ApiFailure ? e.message : NETWORK_MESSAGE, reload: stale });
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setBar(null);
    try {
      await task();
    } catch (e) {
      if (shown.current) fail(e);
      else onAway(e, undefined, `${formatDay(item?.reservedOn ?? form.reservedOn)} の他団体の予約`);
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const found: ReservationErrors & { label?: string } = validateReservation(form);
    if (label.trim().length > LABEL_MAX) found.label = `団体名・メモは ${LABEL_MAX} 文字までにしてください`;
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const input = {
      roomId: Number(form.roomId),
      reservedOn: form.reservedOn,
      startTime: form.startTime,
      endTime: form.endTime,
      label,
    };
    void run(async () => {
      const saved = item
        ? await updateOtherReservation(item.id, item.version, input)
        : await createOtherReservation(input);
      if (shown.current) onChanged(saved);
      else onAway(null, item ? { id: item.id, saved } : undefined);
    });
  }

  function remove() {
    if (!item || !window.confirm('この他団体の予約の記録を消します。元には戻せません。')) return;
    void run(async () => {
      await deleteOtherReservation(item.id, item.version);
      if (shown.current) onChanged(null);
      else onAway(null, { id: item.id, saved: null });
    });
  }

  const field = (name: keyof ReservationForm) => ({
    id: `other-${name}`,
    disabled: busy,
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `other-${name}-err` : undefined,
  });
  const err = (name: keyof ReservationForm | 'label') =>
    errors[name] ? (
      <div id={`other-${name}-err`} className="err">
        {errors[name]}
      </div>
    ) : null;

  return (
    <>
      {bar && (
        <FailureBar
          message={bar.reload && dirty ? `${bar.message}（読み直すと、この画面で書いた内容は消えます）` : bar.message}
          actionLabel={bar.reload ? '読み直す' : undefined}
          onAction={() => onChanged(null)}
          disabled={busy}
        />
      )}
      {item && <h2 className="detail-title">他団体の予約の記録</h2>}
      <p className="gray fee-line">空きを確かめるための記録です（活動・状態・料金はありません）。</p>
      {/* 追加の時の書きかけの知らせは、親が見出しの横に出す（D-69） */}
      {item && <DirtyNote dirty={dirty} />}
      <div className="inline-fields">
        <div>
          <label htmlFor="other-roomId">部屋（必須）</label>
          <RoomSelectBox name={pickedRoom?.name}>
            <select {...field('roomId')} value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}>
              <option value="">選んでください</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </RoomSelectBox>
          {err('roomId')}
        </div>
        <div>
          <label htmlFor="other-reservedOn">日付（必須）</label>
          <input type="date" {...field('reservedOn')} value={form.reservedOn} onChange={(e) => setForm({ ...form, reservedOn: e.target.value })} />
          {err('reservedOn')}
        </div>
        <div className="time-pair">
          <div>
            <label htmlFor="other-startTime">開始（15 分ごと）</label>
            <input type="time" step={900} {...field('startTime')} value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
            {err('startTime')}
          </div>
          <div>
            <label htmlFor="other-endTime">終了</label>
            <input type="time" step={900} {...field('endTime')} value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
            {err('endTime')}
          </div>
        </div>
      </div>
      <label htmlFor="other-label">団体名・メモ（任意、{LABEL_MAX} 文字まで）</label>
      <input
        id="other-label"
        className="name"
        disabled={busy}
        value={label}
        aria-invalid={Boolean(errors.label)}
        aria-describedby={errors.label ? 'other-label-err' : undefined}
        onChange={(e) => setLabel(e.target.value)}
      />
      {err('label')}
      <div className="actions">
        <button type="button" className={saveClass(dirty)} disabled={busy || !dirty} onClick={save}>
          {item ? '保存' : '追加する'}
        </button>
        {item && (
          <button type="button" className="btn danger" disabled={busy} onClick={remove}>
            この記録を消す
          </button>
        )}
        {busy && <span className="gray">送っています…</span>}
        {!item && (
          <button type="button" className="btn reset" disabled={busy || !dirty} onClick={onReset}>
            リセット
          </button>
        )}
      </div>
    </>
  );
}
