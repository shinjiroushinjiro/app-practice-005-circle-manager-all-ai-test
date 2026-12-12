// 会費の画面（要件定義書 2.4・5 章、screen-design.md の「会費のタブだけ月の表」）。#38
// 行がメンバー、列がその月の活動、名前のすぐ右が会費で、その後ろに活動の日（#133）。未払いの人は赤の「未払い」と、上の行の名前で分かる（F-3）。
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { getFeeMonth, recordPayment, updateFeeSettings, type FeeCell, type FeeMonth, type FeeRow } from '../../api/fees';
import { STATUS_LABEL } from '../../api/members';
import { awayMessage } from '../../components/awayMessage';
import { FailureBar } from '../../components/FailureBar';
import { PayForm, canPay, type Paying } from '../../components/PayForm';
import { formatDate, formatDay, formatMonth, formatYen, monthOf, shiftMonth, todayInTokyo } from '../../format';
import { parseMonthlyFee, validateReceivedOn } from './validate';

/** 上の赤い帯。reload があれば「読み直す」のボタンを出す */
type Bar = { message: string; reload?: boolean };

/** 月会費の変更の途中 */
type FeeEdit = { text: string; error: string | null };

const CELL_TEXT: Record<FeeCell, { mark: string; label: string }> = {
  NONE: { mark: '—', label: '対象でない' },
  PRESENT: { mark: '○', label: '出席' },
  ABSENT: { mark: '×', label: '欠席' },
  PLANNED: { mark: '予定', label: '参加予定' },
  CANCELLED: { mark: '中止', label: '中止' },
};

type Props = {
  active: boolean;
  /** 「気をつけること」の帯から、この月を開く合図（n は同じ月をもう一度押した時のため） */
  jump?: { month: string; n: number } | null;
};

export function FeesPage({ active, jump = null }: Props) {
  const [month, setMonth] = useState(() => monthOf(todayInTokyo()));
  const [data, setData] = useState<FeeMonth | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bar, setBar] = useState<Bar | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState<Paying | null>(null);
  const [feeEdit, setFeeEdit] = useState<FeeEdit | null>(null);

  // 最後に始めた読み込みの結果だけを入れる（月の切り替えと保存の後の読み直しが重なっても、表と見出しの月が食い違わない）
  const monthRef = useRef(month);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const fresh = await getFeeMonth(monthRef.current);
      if (mine !== seq.current) return;
      setData(fresh);
      setPaying((p) => (p && canPay(fresh, p.memberId) ? p : null)); // 他の画面で記録済みになった人の欄は閉じる
      setLoadError(null);
    } catch (e) {
      if (mine !== seq.current) return;
      setLoadError(e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);
    }
  }, []);

  useEffect(() => {
    monthRef.current = month;
    void reload();
  }, [month, reload]);

  // ほかのタブから戻った時に読み直す（出欠・中止・メンバーの状態で、未払いが変わっていることがある）
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) void reload();
    wasActive.current = active;
  }, [active, reload]);

  // 「気をつけること」の帯から来た時: その月を開く。同じ月なら読み直す（帯と表の数をそろえる。レビューの指摘）
  useEffect(() => {
    if (!jump) return;
    if (jump.month !== monthRef.current) moveMonth(jump.month);
    else void reload();
    // jump が変わった時だけ動かす
  }, [jump]);

  // 月を変えたら、途中の受け取りは閉じる（別の月のつもりで記録しないように）
  function moveMonth(next: string) {
    // 送った後（busy）は聞かない。「やめて」を選んでも、送信は取り消せないので
    if (paying && !busy && !window.confirm('受け取りの記録が途中です。やめて月を変えますか？')) return;
    setPaying(null);
    setBar(null);
    setDone(null);
    setData(null);
    setMonth(next);
  }

  /** 送っている間はボタンを押せなくする（2 度押しを防ぐ） */
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setDone(null);
    try {
      await task();
    } catch (e) {
      if (!(e instanceof ApiFailure)) setBar({ message: NETWORK_MESSAGE });
      else if (e.kind === 'validation' && paying && e.fieldErrors.receivedOn) {
        setPaying({ ...paying, error: e.fieldErrors.receivedOn });
      } else if (e.kind === 'validation' && feeEdit && e.fieldErrors.monthlyFee) {
        setFeeEdit({ ...feeEdit, error: e.fieldErrors.monthlyFee });
      } else {
        // 他の画面で変わった・もう記録されている・消された: 読み直せば正しい表になる
        const reloadable = e.kind === 'stale' || e.kind === 'rule' || e.kind === 'notFound';
        setBar({ message: e.message, reload: reloadable });
      }
    } finally {
      setBusy(false);
    }
  }

  function startPaying(row: FeeRow) {
    setPaying({ memberId: row.memberId, receivedOn: todayInTokyo(), error: null });
    setBar(null);
    setDone(null);
  }

  function savePayment(row: FeeRow) {
    if (!paying || !data) return;
    const error = validateReceivedOn(paying.receivedOn, todayInTokyo());
    if (error) {
      setPaying({ ...paying, error });
      return;
    }
    const target = data.month; // 表に出ている月（見出しの月）で記録する
    void run(async () => {
      let fresh: FeeMonth;
      try {
        fresh = await recordPayment(row.memberId, target, paying.receivedOn, data.feeVersion);
      } catch (e) {
        if (monthRef.current === target) throw e;
        // 帯から別の月へ移っていた（#149）。移った先の表に、受け取りの欄や理由を出さない
        setPaying(null);
        setBar({ message: awayMessage(e, `${row.name} さんの ${formatMonth(target)}の会費`) });
        return;
      }
      setPaying(null);
      setBar(null);
      setDone(`${row.name} さんの ${formatMonth(target)}の会費 ${formatYen(data.monthlyFee)} を記録しました`);
      // 別の月へ移っていたら、返事（前の月の表）は入れず、今の月を読み直す
      if (monthRef.current !== target) return reload();
      ++seq.current; // 前に始めた読み込みの結果で、記録の後の表を上書きしない
      setData(fresh);
    });
  }

  function saveFee() {
    if (!feeEdit || !data) return;
    const parsed = parseMonthlyFee(feeEdit.text);
    if (typeof parsed === 'string') {
      setFeeEdit({ ...feeEdit, error: parsed });
      return;
    }
    if (parsed === data.monthlyFee) {
      setFeeEdit(null);
      return;
    }
    if (
      !window.confirm(
        `月会費を ${formatYen(data.monthlyFee)} から ${formatYen(parsed)} に変えます。\nこれから記録する支払いから効きます。記録済みの支払いの金額は変わりません。`,
      )
    ) {
      return;
    }
    void run(async () => {
      await updateFeeSettings(parsed, data.feeVersion);
      setFeeEdit(null);
      setBar(null);
      setDone(`月会費を ${formatYen(parsed)} にしました`);
      await reload();
    });
  }

  function onBarReload() {
    void run(async () => {
      setPaying(null);
      setFeeEdit(null); // 古い額のまま、もう一度保存しないように（レビューの指摘）
      setBar(null);
      await reload();
    });
  }

  const thisMonth = monthOf(todayInTokyo());
  const unpaid = data?.rows.filter((r) => r.fee === 'UNPAID') ?? [];
  const paidRows = data?.rows.filter((r) => r.payment) ?? [];
  const received = paidRows.reduce((sum, r) => sum + (r.payment?.amount ?? 0), 0);

  return (
    <section className="right" aria-label="会費">
      {bar && (
        <FailureBar
          message={bar.message}
          actionLabel={bar.reload ? '読み直す' : undefined}
          onAction={onBarReload}
          disabled={busy}
        />
      )}

      <div className="fee-head">
        <div className="year-switch">
          <button type="button" className="btn" disabled={busy} aria-label="前の月" onClick={() => moveMonth(shiftMonth(month, -1))}>
            ◀
          </button>
          <h2 style={{ margin: 0 }}>{formatMonth(month)}の会費</h2>
          <button type="button" className="btn" disabled={busy} aria-label="次の月" onClick={() => moveMonth(shiftMonth(month, 1))}>
            ▶
          </button>
          {month !== thisMonth && (
            <button type="button" className="btn quiet" disabled={busy} onClick={() => moveMonth(thisMonth)}>
              今月へ
            </button>
          )}
        </div>
        {data && (
          <FeeSetting
            monthlyFee={data.monthlyFee}
            edit={feeEdit}
            busy={busy}
            onStart={() => {
              setFeeEdit({ text: String(data.monthlyFee), error: null });
              setDone(null);
            }}
            onChange={(text) => setFeeEdit({ text, error: null })}
            onSave={saveFee}
            onCancel={() => setFeeEdit(null)}
          />
        )}
      </div>

      {done && <p className="ok" role="status">{done}</p>}

      {loadError ? (
        <div>
          <div className="err" role="alert">
            {loadError}
          </div>
          <button type="button" className="btn" onClick={() => void reload()}>
            もう一度読み込む
          </button>
        </div>
      ) : !data || data.month !== month ? (
        <p className="gray">読み込み中…</p>
      ) : (
        <>
          <p className="fee-summary">
            未払い{' '}
            <span className={unpaid.length > 0 ? 'red' : ''}>
              {unpaid.length} 人 ＝ {formatYen(data.unpaidAmount)}
            </span>
            {unpaid.length > 0 && <span>（{unpaid.map((r) => r.name).join('、')}）</span>}
            <span className="gray fee-received">
              受け取り {paidRows.length} 人 ＝ {formatYen(received)}
            </span>
          </p>
          <p className="note">
            ○ 出席　× 欠席　予定 = 今日かこれからの活動　— = 対象でない。未払い = 出席した日が過ぎたのに、支払いの記録が無い人（D-6）。
          </p>
          {data.rows.length === 0 ? (
            <p className="gray">この月は、活動の対象者も支払いの記録もありません。</p>
          ) : (
            <FeeTable
              data={data}
              paying={paying}
              busy={busy}
              onStart={startPaying}
              onChangeDate={(receivedOn) => paying && setPaying({ ...paying, receivedOn, error: null })}
              onSave={savePayment}
              onCancel={() => setPaying(null)}
            />
          )}
        </>
      )}
    </section>
  );
}

type SettingProps = {
  monthlyFee: number;
  edit: FeeEdit | null;
  busy: boolean;
  onStart: () => void;
  onChange: (text: string) => void;
  onSave: () => void;
  onCancel: () => void;
};

/** 月会費の設定（D-4）。1 か所だけで変え、変えた後の記録から効く */
function FeeSetting({ monthlyFee, edit, busy, onStart, onChange, onSave, onCancel }: SettingProps) {
  if (!edit) {
    return (
      <div>
        月会費: <strong>{formatYen(monthlyFee)}</strong>{' '}
        <button type="button" className="btn quiet small" disabled={busy} onClick={onStart}>
          変える
        </button>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor="monthly-fee" style={{ display: 'inline', marginRight: 6 }}>
        月会費（円）
      </label>
      <input
        id="monthly-fee"
        inputMode="numeric"
        style={{ width: 110 }}
        value={edit.text}
        disabled={busy}
        aria-invalid={Boolean(edit.error)}
        aria-describedby={edit.error ? 'monthly-fee-err' : 'monthly-fee-note'}
        onChange={(e) => onChange(e.target.value)}
      />{' '}
      <button type="button" className="btn main" disabled={busy} onClick={onSave}>
        保存
      </button>{' '}
      <button type="button" className="btn quiet" disabled={busy} onClick={onCancel}>
        やめる
      </button>
      {edit.error ? (
        <div id="monthly-fee-err" className="err">
          {edit.error}
        </div>
      ) : (
        <div id="monthly-fee-note" className="note">
          これから記録する支払いから効きます。記録済みの金額は変わりません。
        </div>
      )}
    </div>
  );
}

type TableProps = {
  data: FeeMonth;
  paying: Paying | null;
  busy: boolean;
  onStart: (row: FeeRow) => void;
  onChangeDate: (receivedOn: string) => void;
  onSave: (row: FeeRow) => void;
  onCancel: () => void;
};

function FeeTable({ data, paying, busy, onStart, onChangeDate, onSave, onCancel }: TableProps) {
  const monthLabel = `${Number(data.month.slice(5))} 月の会費`;
  return (
    <table className="fee-table">
      <thead>
        <tr>
          <th scope="col">名前</th>
          {/* 会費の状態と「受け取る」は、名前のすぐ右（押し間違いを防ぐ。#133）。日付の列は後ろに増える */}
          <th scope="col" className="fee-cell">{monthLabel}</th>
          {data.activities.map((a) => (
            <th key={a.id} scope="col" className={a.cancelled ? 'num gray' : 'num'} title={a.title}>
              {formatDay(a.heldOn).slice(0, 5)}
              {a.cancelled && <span className="sr-only">（中止）</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.rows.map((row) => (
          <tr key={row.memberId} className={rowClass(row)}>
            <th scope="row">
              <span className="member-name">
                {row.name}
                {row.memberStatus !== 'ACTIVE' && <span className="gray">（{STATUS_LABEL[row.memberStatus]}）</span>}
              </span>
            </th>
            <td className="fee-cell">
              {paying?.memberId === row.memberId && canPay(data, row.memberId) ? (
                <PayForm
                  memberId={row.memberId}
                  name={row.name}
                  monthlyFee={data.monthlyFee}
                  receivedOn={paying.receivedOn}
                  error={paying.error}
                  busy={busy}
                  onChangeDate={onChangeDate}
                  onSave={() => onSave(row)}
                  onCancel={onCancel}
                />
              ) : (
                <FeeCellView row={row} busy={busy || paying !== null} onStart={onStart} />
              )}
            </td>
            {row.cells.map((c, i) => (
              <td key={data.activities[i]?.id ?? i} className={c === 'NONE' || c === 'CANCELLED' ? 'num gray' : c === 'ABSENT' ? 'num red' : 'num'}>
                <span aria-hidden="true">{CELL_TEXT[c].mark}</span>
                <span className="sr-only">{CELL_TEXT[c].label}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 行の背景の色。未払いは赤、これから（参加予定）は黄。色だけでなく、行の中の文でも伝える */
function rowClass(row: FeeRow): string | undefined {
  if (row.fee === 'UNPAID') return 'unpaid';
  return row.payment || row.fee === 'NONE' ? undefined : 'planned';
}

function FeeCellView({ row, busy, onStart }: { row: FeeRow; busy: boolean; onStart: (row: FeeRow) => void }) {
  if (row.payment) {
    return (
      <span>
        払い済み <span className="gray">（{formatDate(row.payment.receivedOn)} 受け取り・{formatYen(row.payment.amount)}）</span>
      </span>
    );
  }
  if (row.fee === 'NONE') return <span className="gray">集めない（出席なし）</span>;
  return (
    <span>
      <span className="fee-state">
        {row.fee === 'UNPAID' ? <span className="red">未払い</span> : <span className="gray">これから（参加予定）</span>}
      </span>{' '}
      <button type="button" className="btn" disabled={busy} onClick={() => onStart(row)} aria-label={`${row.name} さんの会費を受け取る`}>
        受け取る
      </button>
    </span>
  );
}
