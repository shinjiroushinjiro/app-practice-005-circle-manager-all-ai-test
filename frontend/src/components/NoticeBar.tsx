// 「気をつけること」の帯（H-2）。どのタブでも上に出す。#41
// 押すと、その画面（会費のタブのその月・活動のタブのその活動・会場のタブのその予約）へ移る。どこかで保存した時・タブを移った時・ウィンドウに戻った時に読み直す。
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
  const [open, setOpen] = useState(false); // 「一覧」のカードを開いているか
  const toggleRef = useRef<HTMLButtonElement>(null);
  const barRef = useRef<HTMLElement>(null);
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

  // 種類ごとに文と移り先を決める。知らない種類は出さない（会費として出して、違う画面へ移らないように。レビューの指摘）
  // 帯の 1 つずつと、「一覧」のカードの 1 行ずつは、同じ物（文と移り先を 1 か所で決める）
  // full は「一覧」のカードだけで出す、長い方の文（帯は 1 行に収まりやすいように短くする。D-69）
  type Row = { key: string; go: () => void; text: ReactNode; full?: ReactNode };
  const rows: Row[] = (items ?? []).flatMap((n): Row[] => {
    if (n.kind === 'UPCOMING_PREP' && n.activityId !== null && n.heldOn !== null) {
      const id = n.activityId;
      return [
        {
          key: `${n.kind}-${id}`,
          go: () => onOpenActivity(id),
          text: (
            <>
              {formatDay(n.heldOn)} {n.title}の準備 未完了 <span className="red">{n.count} 件</span>
            </>
          ),
        },
      ];
    }
    if (n.kind === 'PENDING_RESERVATIONS' && n.activityId !== null && n.heldOn !== null) {
      const id = n.activityId;
      return [
        {
          key: `${n.kind}-${id}`,
          go: () => onOpenVenue(id),
          text: (
            <>
              申請中の予約 <span className="red">{n.count} 件</span>（{formatDay(n.heldOn)}）
            </>
          ),
          full: (
            <>
              申請中の予約 <span className="red">{n.count} 件</span>（一番早い予約: {formatDay(n.heldOn)} {n.title}）
            </>
          ),
        },
      ];
    }
    if (n.kind === 'UNPAID_FEES' && n.month !== null) {
      const month = n.month;
      return [
        {
          key: `${n.kind}-${month}`,
          go: () => onOpenFees(month),
          text: (
            <>
              {formatMonth(month)}の会費の未払い{' '}
              <span className="red">
                {n.count} 人{typeof n.amount === 'number' && ` ＝ ${formatYen(n.amount)}`}
              </span>
            </>
          ),
        },
      ];
    }
    return [];
  });
  // 別のタブへ移った時・知らせが 1 つも無くなった時は、カードを閉じる（開いたまま残って、後で勝手に開かないように）
  const [seenTab, setSeenTab] = useState(tab);
  if (tab !== seenTab) {
    setSeenTab(tab);
    setOpen(false);
  }
  if (open && items !== null && rows.length === 0) setOpen(false);
  const listOpen = open && rows.length > 0;

  /** カードを閉じる。キーボードの人の位置が失われないように、「一覧」のボタンへ戻す */
  function closeList() {
    setOpen(false);
    toggleRef.current?.focus();
  }

  // Esc で閉じる（ブラウザーの外の仕組みへの登録なので、効果の中で行う）。フォーカスが帯の外（入力欄など）にある時は、奪わない
  useEffect(() => {
    if (!listOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const active = document.activeElement;
      setOpen(false);
      if (!active || active === document.body || barRef.current?.contains(active)) toggleRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [listOpen]);

  return (
    <section className="notice-bar" aria-label="気をつけること" ref={barRef}>
      <strong>気をつけること:</strong>
      {rows.length > 0 && (
        // 「気をつけること」と同じ行の、すぐ右に置く（D-68。知らせが増えて折り返しても、位置が動かない）
        <button ref={toggleRef} type="button" className="btn notice-toggle" aria-expanded={listOpen} aria-controls="notice-list" onClick={() => setOpen((o) => !o)}>
          {listOpen ? '一覧を閉じる ▲' : `一覧（${rows.length} 件）▼`}
        </button>
      )}
      {items === null && !error && <span className="gray">読み込み中…</span>}
      {items?.length === 0 && <span className="gray">今はありません</span>}
      {rows.map((r) => (
        <button
          key={r.key}
          type="button"
          className="notice"
          onClick={() => {
            setOpen(false); // 帯の知らせを押して移る時も、カードは閉じる
            r.go();
          }}
        >
          {r.text}
        </button>
      ))}
      {listOpen && (
        <section id="notice-list" className="notice-list" aria-label="気をつけることの一覧">
          <ul>
            {rows.map((r) => (
              <li key={r.key}>
                <button
                  type="button"
                  className="notice-row"
                  onClick={() => {
                    closeList();
                    r.go();
                  }}
                >
                  {r.full ?? r.text}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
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
