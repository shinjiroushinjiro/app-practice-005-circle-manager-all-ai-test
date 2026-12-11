// 活動の詳細にある「準備」の箱（要件定義書 2.5 の T-1・T-2、D-27〜D-30）。#54
// 追加・内容の直し・完了の切り替え・削除。どの操作も、返事の「その活動のタスク全部」で一覧を入れ替える。
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Activity } from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { addTask, changeTaskDone, deleteTask, editTask, listTasks, type PrepTask } from '../../api/tasks';
import { awayMessage } from '../../components/awayMessage';
import { FailureBar } from '../../components/FailureBar';
import { formatDay } from '../../format';
import { useShown } from '../venue/useShown';
import { Fold } from './Fold';
import { isPast } from './isPast';
import { TASK_MAX, validateTaskContent } from './prep';

type Props = {
  activity: Activity;
  /** 増えると、タスクを読み直す（ほかのタブから戻った時など） */
  reloadSignal: number;
  /** 保存できた時に呼ぶ。左の一覧の「準備 残り」を読み直すため */
  onChanged: () => void;
  /** 折りたたみの開き閉じ（活動を移っても保つため、親が持つ） */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** この活動から、別の所へ移ろうとしているか（移り先を読んでいる途中も含む） */
  isLeaving: (activityId: number) => boolean;
  /** 返事の前に別の活動へ移っていた時の、失敗の知らせ（#151） */
  onAwayError: (message: string) => void;
};

/** 直している途中のタスク。version は、直し始めた時の版（後から新しい版を読んでも、書きかけを古い版の上に黙って重ねない） */
type Editing = { id: number; content: string; version: number; error: string | null };
type Bar = { message: string; reload: boolean };
type Field = 'draft' | 'edit';

const messageOf = (e: unknown): string => (e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);

export function PrepBox({ activity, reloadSignal, onChanged, open, onOpenChange, isLeaving, onAwayError }: Props) {
  const shown = useShown(); // 別の活動へ移ると、この箱は消える
  const [tasks, setTasks] = useState<PrepTask[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [bar, setBar] = useState<Bar | null>(null);
  const [busy, setBusy] = useState(false);
  // 読み込みを始めるたびに増やす。遅れて返った古い結果は捨てる
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    listTasks(activity.id).then(
      (data) => {
        if (mine !== seq.current) return;
        setTasks(data);
        setLoadError(null);
        // 他の画面で消された・無くなったタスクを直している途中なら、閉じる
        setEditing((e) => (e && data.some((t) => t.id === e.id) ? e : null));
      },
      (e: unknown) => {
        if (mine === seq.current) setLoadError(messageOf(e));
      },
    );
  }, [activity.id, reloadSignal, retry]);

  /** 保存の操作を 1 つずつ行う。成功したら返事で一覧を入れ替え、失敗したら理由を出す */
  async function run(task: () => Promise<PrepTask[]>, field: Field, onOk?: () => void) {
    if (busy) return;
    setBusy(true);
    setBar(null);
    try {
      const list = await task();
      ++seq.current; // 前に始めた読み込みの結果で、保存の後の一覧を上書きしない
      setTasks(list);
      setLoadError(null);
      // 直している途中のタスクが、一覧から無くなっていたら閉じる（読み込みの時と同じ）
      setEditing((cur) => (cur && list.some((t) => t.id === cur.id) ? cur : null));
      onOk?.();
      onChanged();
    } catch (e) {
      if (!shown.current || isLeaving(activity.id)) {
        onAwayError(awayMessage(e, `${formatDay(activity.heldOn)} ${activity.title}の準備`));
      } else if (e instanceof ApiFailure && e.kind === 'validation' && e.fieldErrors.content) {
        const message = e.fieldErrors.content;
        if (field === 'draft') setDraftError(message);
        else setEditing((cur) => cur && { ...cur, error: message });
      } else if (e instanceof ApiFailure && (e.kind === 'stale' || e.kind === 'notFound')) {
        setBar({ message: e.message, reload: true });
      } else {
        setBar({ message: messageOf(e), reload: false });
      }
    } finally {
      setBusy(false);
    }
  }

  function reloadNow() {
    setBar(null);
    setEditing(null);
    setRetry((n) => n + 1);
  }

  function add(e: FormEvent) {
    e.preventDefault();
    const error = validateTaskContent(draft);
    setDraftError(error);
    if (error) return;
    void run(() => addTask(activity.id, draft.trim()), 'draft', () => {
      setDraft('');
      setDraftError(null);
    });
  }

  function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const error = validateTaskContent(editing.content);
    if (error) {
      setEditing({ ...editing, error });
      return;
    }
    const { id, version, content } = editing;
    void run(() => editTask(id, version, content.trim()), 'edit', () => setEditing(null));
  }

  function remove(t: PrepTask) {
    if (!window.confirm(`「${t.content}」を消します。元に戻せません。`)) return;
    void run(() => deleteTask(t.id, t.version), 'edit');
  }

  const total = tasks?.length ?? 0;
  const doneCount = tasks?.filter((t) => t.done).length ?? 0;
  const titleId = `prep-title-${activity.id}`;
  const draftId = `prep-draft-${activity.id}`;

  return (
    <section className="box" aria-labelledby={titleId}>
      <Fold
        title={`準備${tasks && total > 0 ? `（済み ${doneCount} / ${total}）` : ''}`}
        titleId={titleId}
        open={open}
        onOpenChange={onOpenChange}
        forceOpen={Boolean(loadError || bar || draftError || draft.trim() || editing)}
      >
      {activity.cancelled && (
        <div className="note">中止の活動です。準備は残りますが、左の一覧には出ません。</div>
      )}
      {!activity.cancelled && isPast(activity) && (
        <div className="note">過ぎた活動です。完了の付け忘れは、ここで直せます。</div>
      )}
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
          準備を読み込めませんでした: {loadError}{' '}
          <button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>
            もう一度読み込む
          </button>
        </div>
      )}
      {tasks === null && !loadError && <p className="gray">読み込み中…</p>}
      {tasks?.length === 0 && <p className="gray">まだ準備はありません。下の欄から足してください。</p>}
      {tasks && tasks.length > 0 && (
        <ul className="tasks">
          {tasks.map((t) =>
            editing?.id === t.id ? (
              <li key={t.id} className="task">
                <form onSubmit={saveEdit}>
                  <input
                    className="name"
                    aria-label={`「${t.content}」の内容を直す`}
                    aria-invalid={Boolean(editing.error)}
                    value={editing.content}
                    disabled={busy}
                    onChange={(e) => setEditing({ ...editing, content: e.target.value, error: null })}
                  />{' '}
                  <button type="submit" className="btn main" disabled={busy}>
                    保存
                  </button>{' '}
                  <button type="button" className="btn quiet" disabled={busy} onClick={() => setEditing(null)}>
                    やめる
                  </button>
                  {editing.error && <div className="err">{editing.error}</div>}
                </form>
              </li>
            ) : (
              <li key={t.id} className="task">
                <label>
                  <input
                    type="checkbox"
                    checked={t.done}
                    disabled={busy}
                    onChange={() => void run(() => changeTaskDone(t.id, t.version, !t.done), 'edit')}
                  />{' '}
                  <span className={t.done ? 'done' : undefined}>{t.content}</span>
                  {t.done && <span className="gray">（済み）</span>}
                </label>{' '}
                <button
                  type="button"
                  className="btn quiet"
                  disabled={busy}
                  aria-label={`「${t.content}」を直す`}
                  onClick={() => {
                    setBar(null);
                    setEditing({ id: t.id, content: t.content, version: t.version, error: null });
                  }}
                >
                  直す
                </button>{' '}
                <button
                  type="button"
                  className="btn quiet"
                  disabled={busy}
                  aria-label={`「${t.content}」を消す`}
                  onClick={() => remove(t)}
                >
                  消す
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      <form onSubmit={add}>
        <label htmlFor={draftId}>準備を足す（{TASK_MAX} 文字まで）</label>
        <input
          id={draftId}
          className="name"
          aria-invalid={Boolean(draftError)}
          aria-describedby={draftError ? `${draftId}-err` : undefined}
          value={draft}
          disabled={busy}
          onChange={(e) => {
            setDraft(e.target.value);
            setDraftError(null);
          }}
        />{' '}
        <button type="submit" className="btn main" disabled={busy}>
          足す
        </button>
        {draftError && (
          <div id={`${draftId}-err`} className="err">
            {draftError}
          </div>
        )}
      </form>
      </Fold>
    </section>
  );
}
