// 活動タブの左の下にある「メモを探す」（要件定義書 2.6 の N-3、D-36〜D-38）。#60
// 「探す」を押した時だけ探す。遅れて届いた古い結果は捨てる（seq）。
import { useId, useRef, useState } from 'react';
import { CATEGORY_LABEL, type ActivityCategory } from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { searchNotes, type NoteSearchResult } from '../../api/notes';
import { formatDay } from '../../format';
import { NOTE_LABEL } from './note';

const FIELD_LABEL: Record<string, string> = { ...NOTE_LABEL, title: '題名' };

export const SEARCH_MAX_WORDS = 5;
export const SEARCH_MAX_LENGTH = 100;

/** 探す前の確かめ（サーバーと同じ決まり。D-38）。問題が無ければ null */
export function checkQuery(q: string): string | null {
  const text = q.trim();
  if (text.length > SEARCH_MAX_LENGTH) return `探す言葉は全部で ${SEARCH_MAX_LENGTH} 文字までです`;
  if (text && text.split(/[\s　]+/).length > SEARCH_MAX_WORDS) return `言葉は ${SEARCH_MAX_WORDS} 個までです`;
  return null;
}

type Props = { onOpen: (activityId: number) => void };

export function NoteSearch({ onOpen }: Props) {
  const id = useId();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<ActivityCategory | ''>('');
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<NoteSearchResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  function submit() {
    const found = checkQuery(q);
    setProblem(found);
    if (found) return;
    const mine = ++seq.current;
    setBusy(true);
    setFailure(null);
    searchNotes(q.trim(), category || null).then(
      (data) => {
        if (mine !== seq.current) return;
        setResult(data);
        setBusy(false);
      },
      (e: unknown) => {
        if (mine !== seq.current) return;
        setResult(null); // 古い結果を、新しい探し方の結果のように見せない
        setFailure(e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);
        setBusy(false);
      },
    );
  }

  return (
    <section className="search" aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`}>過去のメモを探す</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor={`${id}-q`}>言葉（空白で区切ると、全部を含むものが出ます）</label>
        <input
          id={`${id}-q`}
          type="text"
          value={q}
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? `${id}-err` : undefined}
          onChange={(e) => {
            setQ(e.target.value);
            setProblem(null);
          }}
        />
        {problem && (
          <div id={`${id}-err`} className="err">
            {problem}
          </div>
        )}
        <label htmlFor={`${id}-c`}>種類</label>
        <select id={`${id}-c`} value={category} onChange={(e) => setCategory(e.target.value as ActivityCategory | '')}>
          <option value="">すべて</option>
          {(Object.keys(CATEGORY_LABEL) as ActivityCategory[]).map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>{' '}
        <button type="submit" className="btn main">
          探す
        </button>
        {busy && <span className="gray"> 探しています…</span>}
      </form>
      {failure && (
        <div className="err" role="alert">
          {failure}
        </div>
      )}
      {result && !failure && (
        <div aria-live="polite">
          {result.hits.length === 0 ? (
            <p className="gray">見つかりませんでした</p>
          ) : (
            <>
              <p className="gray">{result.hits.length} 件{result.truncated ? '（50 件までです。言葉を足して絞ってください）' : ''}</p>
              <ul className="rows">
                {result.hits.map((h) => (
                  <li key={h.activityId}>
                    <button type="button" className="item" onClick={() => onOpen(h.activityId)}>
                      <span className="item-title">
                        {formatDay(h.heldOn)} {h.title}
                      </span>
                      <small>
                        {CATEGORY_LABEL[h.category]}・{FIELD_LABEL[h.field]}: {h.snippet}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
