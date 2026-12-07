// 「気をつけること」の帯（H-2）。どのタブでも上に出す。#41
// 押すと、その画面（会費のタブのその月・活動のタブのその活動・会場のタブのその予約）へ移る。どこかで保存した時・タブを移った時・ウィンドウに戻った時に読み直す。
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiFailure, NETWORK_MESSAGE, onDataChanged } from '../api/client';
import { getNotices, type Notice } from '../api/notices';
import { formatDay, formatMonth, formatYen } from '../format';

type Props = {
  /** 今のタブ。変わったら読み直す */
  tab: string;
  /** 会費の未払いを押した時 */
  onOpenFees: (month: string) => void;
  /** 近い活動の未完了の準備を押した時（活動のタブでその活動を選ぶ） */
  onOpenActivity: (activityId: number) => void;
  /** 申請中の予約を押した時（会場のタブで、その活動の予約を開く） */
  onOpenVenue: (activityId: number) => void;
};

export function NoticeBar({ tab, onOpenFees, onOpenActivity, onOpenVenue }: Props) {
  // items: 最後に読めた知らせ（null はまだ 1 回も読めていない）。読み直しに失敗しても消さない（見落としを防ぐ。レビューの指摘）
  const [items, setItems] = useState<Notice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  // 最後に始めた読み込みの結果だけを入れる（保存が続いても、古い数で上書きしない）
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const data = await getNotices();
      if (mine !== seq.current) return;
      setItems(data.items);
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [tab, reload]);

  useEffect(() => {
    const stop = onDataChanged(() => void reload());
    const onFocus = () => void reload(); // 別のウィンドウで変えて戻ってきた時・日付が変わった時
    window.addEventListener('focus', onFocus);
    return () => {
      stop();
      window.removeEventListener('focus', onFocus);
    };
  }, [reload]);

  return (
    <section className="notice-bar" aria-label="気をつけること">
      <strong>気をつけること:</strong>
      {items === null && !error && <span className="gray">読み込み中…</span>}
      {items?.length === 0 && <span className="gray">今はありません</span>}
      {items?.map((n) => {
        // 種類ごとに文と移り先を決める。知らない種類は出さない（会費として出して、違う画面へ移らないように。レビューの指摘）
        if (n.kind === 'UPCOMING_PREP' && n.activityId !== null && n.heldOn !== null) {
          const id = n.activityId;
          return (
            <button key={`${n.kind}-${id}`} type="button" className="notice" onClick={() => onOpenActivity(id)}>
              {formatDay(n.heldOn)} {n.title}の準備 未完了 <span className="red">{n.count} 件</span>
            </button>
          );
        }
        if (n.kind === 'PENDING_RESERVATIONS' && n.activityId !== null && n.heldOn !== null) {
          const id = n.activityId;
          return (
            <button key={n.kind} type="button" className="notice" onClick={() => onOpenVenue(id)}>
              申請中の予約 <span className="red">{n.count} 件</span>（一番早い予約: {formatDay(n.heldOn)} {n.title}）
            </button>
          );
        }
        if (n.kind === 'UNPAID_FEES' && n.month !== null) {
          const month = n.month;
          return (
            <button key={`${n.kind}-${month}`} type="button" className="notice" onClick={() => onOpenFees(month)}>
              {formatMonth(month)}の会費の未払い <span className="red">
                {n.count} 人{typeof n.amount === 'number' && ` ＝ ${formatYen(n.amount)}`}
              </span>
            </button>
          );
        }
        return null;
      })}
      {error && (
        <>
          <span className="red">
            {items === null ? '読み込めませんでした' : '新しい内容を読み込めませんでした（上は前に読んだ内容）'}（{error}）
          </span>
          <button type="button" className="btn" onClick={() => void reload()}>
            もう一度読み込む
          </button>
        </>
      )}
    </section>
  );
}
