import type { Activity, ActivityDetail } from '../../api/activities';
import type { FeeMonth } from '../../api/fees';
import { STATUS_LABEL } from '../../api/members';
import type { Paying } from '../../components/PayForm';
import { monthOf } from '../../format';
import { AttendanceFee } from './AttendanceFee';
import { Fold } from './Fold';
import { isPast } from './isPast';

type TableProps = {
  detail: ActivityDetail;
  busy: boolean;
  onToggle: (a: Activity, memberId: number, absent: boolean) => void;
  fees: FeeMonth | null;
  feesError: string | null;
  onRetryFees: () => void;
  paying: Paying | null;
  onStartPaying: (memberId: number) => void;
  onChangeDate: (receivedOn: string) => void;
  onSavePayment: (memberId: number, name: string) => void;
  onCancelPaying: () => void;
  /** 折りたたみの開き閉じ（活動を移っても保つため、親が持つ） */
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function AttendanceTable(props: TableProps) {
  const { detail, busy, onToggle, fees, paying } = props;
  const a = detail.activity;
  // 会費は、表に出ている月（活動の月）の分だけを使う
  const monthFees = fees && fees.month === monthOf(a.heldOn) ? fees : null;
  // 過ぎた活動は、欠席にしなかった人を出席とみなす（D-3）ので、「予定」と言わない
  const past = isPast(a);
  return (
    <div className="box">
      <Fold
        title={`出欠: ${past ? '出席' : '出席予定'} ${a.attendingCount} 人／欠席 ${a.absentCount} 人（対象 ${a.targetCount} 人）`}
        open={props.open}
        onOpenChange={props.onOpenChange}
        forceOpen={Boolean(props.feesError || paying)}
      >
      {a.cancelled && <div className="note">中止の活動は、出欠を変えられません（中止を外せば変えられます）。</div>}
      {props.feesError && (
        <div className="err" role="alert">
          会費を読み込めませんでした: {props.feesError}{' '}
          <button type="button" className="btn" onClick={props.onRetryFees}>
            もう一度読み込む
          </button>
        </div>
      )}
      {detail.attendances.length === 0 ? (
        <p className="gray">対象者がいません（作った時に、在籍のメンバーがいませんでした）。</p>
      ) : (
        <table className="attend-table">
          <thead>
            <tr>
              <th>名前</th>
              <th>出欠</th>
              <th>{Number(a.heldOn.slice(5, 7))} 月の会費</th>
            </tr>
          </thead>
          <tbody>
            {detail.attendances.map((t) => (
              <tr key={t.memberId} className={t.absent ? 'absent-row' : undefined}>
                <td>
                  <span className="member-name">
                    {t.name}
                    {t.memberStatus !== 'ACTIVE' && <span className="gray">（今は{STATUS_LABEL[t.memberStatus]}）</span>}
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    className={t.absent ? 'btn on' : 'btn'}
                    aria-pressed={t.absent}
                    aria-label={`${t.name} を欠席にする`}
                    disabled={busy || a.cancelled}
                    onClick={() => onToggle(a, t.memberId, !t.absent)}
                  >
                    欠席
                  </button>{' '}
                  <span className={t.absent ? 'badge-absent' : 'gray'}>{t.absent ? '欠席' : past ? '出席' : '参加予定'}</span>
                </td>
                <td>
                  <AttendanceFee
                    memberId={t.memberId}
                    name={t.name}
                    fees={monthFees}
                    paying={paying}
                    busy={busy}
                    onStart={props.onStartPaying}
                    onChangeDate={props.onChangeDate}
                    onSave={(memberId) => props.onSavePayment(memberId, t.name)}
                    onCancel={props.onCancelPaying}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="note">「欠席」を押すと欠席になり、もう一度押すと戻ります。欠席にしなかった人は出席とみなします。</div>
      <div className="note">
        会費は、その月に出席した日に集めます（休んだら次に出席した日）。未払い = 出席した日が過ぎたのに記録が無い、まだ =
        これから出席する予定、集めない = その月に出席が無い。
      </div>
      </Fold>
    </div>
  );
}
