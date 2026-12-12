// メンバーごとの会費の支払いの履歴（F-5）と、間違えた記録の取り消し（F-6）。メンバーの詳細の中に出す。#40
import { useEffect, useState } from 'react';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { deletePayment, listPayments, type MemberPayment } from '../../api/fees';
import type { Member } from '../../api/members';
import { formatDate, formatMonth, formatYen, todayInTokyo } from '../../format';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: MemberPayment[] };

type Props = {
  member: Member;
  /** 増えたら読み直す（会費・活動のタブから戻った時など。他で記録されていることがある） */
  refreshKey: number;
};

export function PaymentHistoryBox({ member, refreshKey }: Props) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [showPast, setShowPast] = useState(false); // 今年より前の支払いを開いているか（#158）

  useEffect(() => {
    // 最後に始めた読み込みの結果だけを入れる（遅れて返った古い結果は捨てる）
    let current = true;
    listPayments(member.id)
      .then((data) => current && setLoad({ state: 'ok', data }))
      .catch((e: unknown) => {
        if (current) setLoad({ state: 'error', message: e instanceof ApiFailure ? e.message : NETWORK_MESSAGE });
      });
    return () => {
      current = false;
    };
  }, [member.id, retry, refreshKey]);

  async function remove(p: MemberPayment) {
    if (
      busy ||
      !window.confirm(
        `${member.name} さんの ${formatMonth(p.targetMonth)}の会費（${formatYen(p.amount)}・${formatDate(p.receivedOn)} 受け取り）の記録を消します。\n元に戻せません。間違えて記録したときだけ使ってください。`,
      )
    ) {
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await deletePayment(p.id, member.id);
      setMessage({ text: `${formatMonth(p.targetMonth)}の記録を消しました`, error: false });
    } catch (e) {
      // 他の画面で先に消されていたら「見つからない」。どちらでも、読み直して今の履歴を見せる
      setMessage({ text: e instanceof ApiFailure ? e.message : NETWORK_MESSAGE, error: true });
    } finally {
      setBusy(false);
      setRetry((r) => r + 1);
    }
  }

  // 対象の月の年（1〜12 月の区切り。D-66）で分ける。先の年の分（前払い）は、今年と一緒に上に出す
  const thisYear = Number(todayInTokyo().slice(0, 4));
  const all = load.state === 'ok' ? load.data : [];
  const recent = all.filter((p) => Number(p.targetMonth.slice(0, 4)) >= thisYear);
  const past = all.filter((p) => Number(p.targetMonth.slice(0, 4)) < thisYear);

  const table = (rows: MemberPayment[], label: string) => (
    <table className="history" aria-label={label}>
      <thead>
        <tr>
          <th scope="col">対象の月</th>
          <th scope="col">受け取った日</th>
          <th scope="col">金額</th>
          <th scope="col">
            <span className="sr-only">取り消し</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.id}>
            <td>{formatMonth(p.targetMonth)}</td>
            <td>{formatDate(p.receivedOn)}</td>
            <td>{formatYen(p.amount)}</td>
            <td>
              <button
                type="button"
                className="btn quiet"
                disabled={busy}
                onClick={() => void remove(p)}
                aria-label={`${formatMonth(p.targetMonth)}の記録を取り消す`}
              >
                取り消す
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <section className="box" aria-label="会費の支払い">
      <h3>会費の支払い</h3>
      {message &&
        (message.error ? (
          <div className="err" role="alert">
            {message.text}
          </div>
        ) : (
          <div className="ok" role="status">
            {message.text}
          </div>
        ))}
      {load.state === 'loading' && <p className="gray">読み込み中…</p>}
      {load.state === 'error' && (
        <div>
          <div className="err" role="alert">
            {load.message}
          </div>
          <button type="button" className="btn" onClick={() => setRetry(retry + 1)}>
            もう一度読み込む
          </button>
        </div>
      )}
      {load.state === 'ok' &&
        (load.data.length === 0 ? (
          <p className="gray">支払いの記録はありません。</p>
        ) : (
          <>
            {recent.length > 0 ? table(recent, `${thisYear} 年からの支払い`) : <p className="gray">{thisYear} 年の支払いの記録はありません。</p>}
            {past.length > 0 && (
              <>
                <button type="button" className="btn past-toggle" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>
                  {thisYear - 1} 年以前の記録（{past.length} 件）<span aria-hidden="true">{showPast ? '▲' : '▼'}</span>
                </button>
                {showPast && table(past, `${thisYear - 1} 年以前の支払い`)}
              </>
            )}
          </>
        ))}
      <div className="note">受け取りは、会費のタブか、活動の出欠の表で記録します。取り消すと、その月は未払いに戻ります。</div>
    </section>
  );
}
