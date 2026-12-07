// 会費の受け取りの記録（F-1・F-4）。会費のタブと、活動の出欠の表で使う。#38・#40
// 金額は月会費で決まり、ここでは変えられない（D-4）。
import type { FeeMonth } from '../api/fees';
import { formatYen, todayInTokyo } from '../format';

/** 受け取りの記録の途中（1 人分） */
export type Paying = { memberId: number; receivedOn: string; error: string | null };

/** 受け取りを記録できる人か（未払い・これからの人だけ。D-24） */
export function canPay(fees: FeeMonth, memberId: number): boolean {
  const row = fees.rows.find((r) => r.memberId === memberId);
  return Boolean(row && !row.payment && row.fee !== 'NONE');
}

type Props = {
  memberId: number;
  name: string;
  monthlyFee: number;
  receivedOn: string;
  error: string | null;
  busy: boolean;
  onChangeDate: (receivedOn: string) => void;
  onSave: () => void;
  onCancel: () => void;
};

export function PayForm({ memberId, name, monthlyFee, receivedOn, error, busy, onChangeDate, onSave, onCancel }: Props) {
  const id = `received-${memberId}`;
  return (
    <div className="pay-form">
      <label htmlFor={id} style={{ display: 'inline', marginTop: 0, marginRight: 4 }}>
        受け取った日
      </label>
      <input
        id={id}
        type="date"
        value={receivedOn}
        max={todayInTokyo()}
        disabled={busy}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => onChangeDate(e.target.value)}
      />{' '}
      <button type="button" className="btn main" disabled={busy} onClick={onSave} title={`${name} さんの会費`}>
        {formatYen(monthlyFee)} を記録する
      </button>{' '}
      <button type="button" className="btn quiet" disabled={busy} onClick={onCancel}>
        やめる
      </button>
      {busy && <span className="gray"> 送っています…</span>}
      {error && (
        <div id={`${id}-err`} className="err">
          {error}
        </div>
      )}
    </div>
  );
}
