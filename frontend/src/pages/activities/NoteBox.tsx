// 活動の詳細にある「活動メモ」の箱（要件定義書 2.6 の N-1・N-2、D-32〜D-35）。#58
// 活動ごとに 1 つ。折りたたみ。同じ種類の前回の申し送りは、青い帯で、折りたたみの外に出す。
import { useEffect, useRef, useState } from 'react';
import type { Activity } from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { deleteNote, getNote, saveNote, type ActivityNote, type NoteInput, type NoteView } from '../../api/notes';
import { awayMessage } from '../../components/awayMessage';
import { DIRTY_TEXT, saveClass } from '../../components/DirtyNote';
import { useShown } from '../venue/useShown';
import { FailureBar } from '../../components/FailureBar';
import { formatDay } from '../../format';
import { NOTE_FIELDS, NOTE_LABEL, NOTE_MAX, emptyNote, normalizeNote, sameNote, validateNote, type NoteErrors } from './note';

type Props = {
  activity: Activity;
  /** 増えると、読み直す（ほかのタブから戻った時など）。書きかけがあれば、書きかけは残す */
  reloadSignal: number;
  /** 書きかけがあるかが変わった時に呼ぶ。活動を移る・タブを閉じる前に確かめるため */
  onDirtyChange: (dirty: boolean) => void;
  /** 活動を移るたびに増える番号 */
  currentView: () => number;
  /** 返事の前に別の活動へ移っていた時の、失敗の知らせ（#151） */
  onAwayError: (message: string) => void;
};

type Bar = { message: string; reload: boolean };

const messageOf = (e: unknown): string => (e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);

const formOf = (note: ActivityNote | null): NoteInput =>
  note
    ? { content: note.content, goodPoints: note.goodPoints, improvements: note.improvements, handover: note.handover }
    : emptyNote();

export function NoteBox({ activity, reloadSignal, onDirtyChange, currentView, onAwayError }: Props) {
  const shown = useShown(); // 別の活動へ移ると、この箱は消える
  const [view, setView] = useState<NoteView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [form, setForm] = useState<NoteInput>(emptyNote);
  // 欄を作った時の値と版。変更の有無はこれと比べ、保存はこの版で送る（後から新しい版を読んでも、書きかけを古い版の上に黙って重ねない）
  const [base, setBase] = useState<{ form: NoteInput; version: number | null }>(() => ({
    form: emptyNote(),
    version: null,
  }));
  const [errors, setErrors] = useState<NoteErrors>({});
  const [bar, setBar] = useState<Bar | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  // 待っている間に変わる値は、最新を ref で読む
  const formRef = useRef(form);
  formRef.current = form;
  const baseRef = useRef(base);
  baseRef.current = base;
  const discard = useRef(false); // 「読み直す」を押した時は、書きかけを捨てて新しい版で作り直す
  const firstLoad = useRef(true);
  const seq = useRef(0);

  const dirty = !sameNote(form, base.form);

  function startForm(note: ActivityNote | null) {
    const f = formOf(note);
    setForm(f);
    setBase({ form: f, version: note ? note.version : null });
    setErrors({});
  }

  useEffect(() => {
    const mine = ++seq.current;
    getNote(activity.id).then(
      (data) => {
        if (mine !== seq.current) return;
        setView(data);
        setLoadError(null);
        // 書きかけが無い時（または「読み直す」を押した時）だけ、欄を新しい版で作り直す
        const wasDiscard = discard.current;
        discard.current = false;
        if (wasDiscard || sameNote(formRef.current, baseRef.current.form)) startForm(data.note);
        if (firstLoad.current) {
          firstLoad.current = false;
          setOpen(data.note !== null); // 書いてあるメモは開いて見せる
        }
      },
      (e: unknown) => {
        if (mine !== seq.current) return;
        discard.current = false; // 失敗した「読み直す」の意図を、後の自動の読み直しに持ち越さない
        setLoadError(messageOf(e));
      },
    );
    // 日付・種類・開始・中止が変わると「前回」が変わるので、読み直す（書きかけは残す）
  }, [activity.id, activity.heldOn, activity.category, activity.startTime, activity.cancelled, reloadSignal, retry]);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  // 別の活動へ移る（この箱が消える）時は、書きかけは無くなっている
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setDone(null);
    setBar(null);
    const sentFrom = currentView();
    try {
      await task();
    } catch (e) {
      if (!shown.current || currentView() !== sentFrom) {
        onAwayError(awayMessage(e, `${formatDay(activity.heldOn)} ${activity.title}のメモ`));
      } else if (e instanceof ApiFailure && e.kind === 'validation' && NOTE_FIELDS.some((k) => e.fieldErrors[k])) {
        const next: NoteErrors = {};
        for (const k of NOTE_FIELDS) {
          const message = e.fieldErrors[k];
          if (message) next[k] = message;
        }
        setErrors(next);
      } else if (e instanceof ApiFailure && (e.kind === 'stale' || e.kind === 'notFound')) {
        setBar({
          message: dirty ? `${e.message}（読み直すと、書いた内容は消えます）` : e.message,
          reload: true,
        });
      } else {
        setBar({ message: messageOf(e), reload: false });
      }
    } finally {
      setBusy(false);
    }
  }

  function reloadNow() {
    discard.current = true;
    setBar(null);
    setRetry((n) => n + 1);
  }

  function save() {
    const found = validateNote(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const input = normalizeNote(form);
    const { version } = base;
    void run(async () => {
      const saved = await saveNote(activity.id, input, version);
      ++seq.current; // 前に始めた読み込みの結果で、保存の後の内容を上書きしない
      setView(saved);
      setLoadError(null);
      startForm(saved.note);
      setDone('保存しました');
    });
  }

  function remove() {
    const { version } = base;
    if (version === null) return;
    if (!window.confirm('メモを消します。元に戻せません。')) return;
    void run(async () => {
      await deleteNote(activity.id, version);
      ++seq.current;
      setView((v) => v && { ...v, note: null });
      startForm(null);
      setDone('消しました');
    });
  }

  const titleId = `note-title-${activity.id}`;
  const previous = view?.previous ?? null;
  const written = base.version !== null; // 「消す」ボタンと同じ元で決める

  return (
    <section className="box note-box" aria-labelledby={titleId}>
      <h3 id={titleId}>活動メモ</h3>
      {previous && (
        <aside className="prev" aria-label="前回の申し送り">
          <strong>
            前回の申し送り（{formatDay(previous.heldOn)} {previous.title}）
          </strong>
          <p className="pre">{previous.handover}</p>
        </aside>
      )}
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          {view === null && !loadError
            ? '読み込み中…'
            : written
              ? 'メモを開く（書いてあります）'
              : 'メモを書く（まだ書いていません）'}
          {dirty && <span className="dirty-inline">{DIRTY_TEXT}</span>}
        </summary>
        {bar && (
          <FailureBar
            message={bar.message}
            actionLabel={bar.reload ? '読み直す' : undefined}
            onAction={reloadNow}
            disabled={busy}
          />
        )}
        {loadError && (
          <div className="err" role="alert">
            メモを読み込めませんでした: {loadError}{' '}
            <button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>
              もう一度読み込む
            </button>
          </div>
        )}
        {NOTE_FIELDS.map((k) => {
          const id = `note-${k}-${activity.id}`;
          return (
            <div key={k}>
              <label htmlFor={id}>{NOTE_LABEL[k]}</label>
              <textarea
                id={id}
                aria-invalid={Boolean(errors[k])}
                aria-describedby={errors[k] ? `${id}-err` : undefined}
                value={form[k]}
                disabled={busy}
                onChange={(e) => {
                  setForm({ ...form, [k]: e.target.value });
                  setDone(null);
                  setErrors((cur) => {
                    const next = { ...cur };
                    delete next[k];
                    return next;
                  });
                }}
              />
              <div className={form[k].trim().length > NOTE_MAX ? 'count red' : 'count'}>
                {`${form[k].trim().length.toLocaleString('ja-JP')} / ${NOTE_MAX.toLocaleString('ja-JP')} 文字`}
              </div>
              {errors[k] && (
                <div id={`${id}-err`} className="err">
                  {errors[k]}
                </div>
              )}
            </div>
          );
        })}
        <div className="actions">
          <button type="button" className={saveClass(dirty)} disabled={busy || !dirty} onClick={save}>
            メモを保存
          </button>{' '}
          {base.version !== null && (
            <button type="button" className="btn quiet" disabled={busy} onClick={remove}>
              メモを消す
            </button>
          )}
          {busy && <span className="gray">送っています…</span>}
          {done && !busy && (
            <span className="ok" role="status">
              {done}
            </span>
          )}
        </div>
      </details>
    </section>
  );
}
