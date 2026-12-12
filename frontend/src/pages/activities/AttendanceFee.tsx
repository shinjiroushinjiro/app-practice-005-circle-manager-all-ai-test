// 活動の出欠の表の「その月の会費」のマス（F-4）。#40
// 会費は、その月に出席した日に集める（休んだら次に出席した日）。その場で受け取りを記録できる。
import type { FeeMonth } from '../../api/fees';
import { PayForm, type Paying } from '../../components/PayForm';
import { formatDate } from '../../format';

type Props = {
  memberId: number;
  name: string;
  fees: FeeMonth | null;
  paying: Paying | null;
  busy: boolean;
  onStart: (memberId: number) => void;
  onChangeDate: (receivedOn: string) => void;
  onSave: (memberId: number) => void;
  onCancel: () => void;
};

export function AttendanceFee({ memberId, name, fees, paying, busy, onStart, onChangeDate, onSave, onCancel }: Props) {
  if (!fees) return <span className="gray">…</span>;
  const row = fees.rows.find((r) => r.memberId === memberId);
  if (!row) return <span className="gray">—</span>;
  if (row.payment) {
    return (
      <span>
        払い済み <span className="gray">（{formatDate(row.payment.receivedOn)}）</span>
      </span>
    );
  }
  if (row.fee === 'NONE') return <span className="gray">集めない</span>;
  if (paying?.memberId === memberId) {
    return (
      <PayForm
        memberId={memberId}
        name={name}
        monthlyFee={fees.monthlyFee}
        receivedOn={paying.receivedOn}
        error={paying.error}
        busy={busy}
        onChangeDate={onChangeDate}
        onSave={() => onSave(memberId)}
        onCancel={onCancel}
      />
    );
  }
  return (
    <span>
      <span className="attend-state">{row.fee === 'UNPAID' ? <span className="red">未払い</span> : <span className="gray">まだ</span>}</span>{' '}
      <button
        type="button"
        className="btn"
        disabled={busy || paying !== null}
        onClick={() => onStart(memberId)}
        aria-label={`${name} さんの会費を受け取る`}
      >
        受け取る
      </button>
    </span>
  );
}
