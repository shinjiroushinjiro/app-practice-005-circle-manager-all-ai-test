// 「気をつけること」の帯（H-2）。どのタブでも上に出す。#41
// 押すと、その画面（今は会費のタブのその月）へ移る。どこかで保存した時・タブを移った時・ウィンドウに戻った時に読み直す。
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiFailure, NETWORK_MESSAGE, onDataChanged } from '../api/client';
import { getNotices, type Notice } from '../api/notices';
import { formatMonth } from '../format';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; items: Notice[] };

type Props = {
  /** 今のタブ。変わったら読み直す */
  tab: string;
  /** 会費の未払いを押した時 */
  onOpenFees: (month: string) => void;
};

export function NoticeBar({ tab, onOpenFees }: Props) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const seq = useRef(0);

  // 最後に始めた読み込みの結果だけを入れる（保存が続いても、古い数で上書きしない）
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const data = await getNotices();
      if (mine === seq.current) setLoad({ state: 'ok', items: data.items });
    } catch (e) {
      if (mine === seq.current) setLoad({ state: 'error', message: e instanceof ApiFailure ? e.message : NETWORK_MESSAGE });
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
      {load.state === 'loading' && <span className="gray">読み込み中…</span>}
      {load.state === 'error' && (
        <>
          <span className="red">読み込めませんでした（{load.message}）</span>
          <button type="button" className="btn" onClick={() => void reload()}>
            もう一度読み込む
          </button>
        </>
      )}
      {load.state === 'ok' && load.items.length === 0 && <span className="gray">今はありません</span>}
      {load.state === 'ok' &&
        load.items.map((n) => (
          <button key={`${n.kind}-${n.month}`} type="button" className="notice" onClick={() => onOpenFees(n.month)}>
            {formatMonth(n.month)}の会費の未払い <span className="red">{n.count} 人</span>
          </button>
        ))}
    </section>
  );
}
