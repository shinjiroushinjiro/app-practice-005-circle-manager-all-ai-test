// 活動と出欠の画面（要件定義書 2.3・H-1・5 章、screen-design.md の案 2）。#30
// 左に月の一覧、右に選んだ活動の編集・中止・出欠の表。別のページに移らない。
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CATEGORY_LABEL,
  changeAbsent,
  changeCancelled,
  createActivity,
  deleteActivity,
  getActivity,
  hhmm,
  listActivities,
  nextActivity,
  updateActivity,
  type Activity,
  type ActivityCategory,
  type ActivityDetail,
  type ActivityInput,
} from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { getFeeMonth, recordPayment, type FeeMonth } from '../../api/fees';
import { STATUS_LABEL } from '../../api/members';
import { FailureBar } from '../../components/FailureBar';
import { canPay, type Paying } from '../../components/PayForm';
import { formatDay, formatMonth, formatYen, monthOf, shiftMonth, todayInTokyo } from '../../format';
import { validateReceivedOn } from '../fees/validate';
import { AttendanceFee } from './AttendanceFee';
import { CONTENT_MAX, TITLE_MAX, normalizeActivity, validateActivity, type ActivityFieldErrors } from './validate';

type Selection = { mode: 'none' } | { mode: 'new' } | { mode: 'edit'; detail: ActivityDetail };
/** reloadFees: 会費だけを読み直す（会費の断りのとき。活動の欄の書きかけを消さない） */
type Bar = { message: string; action?: 'reloadDetail' | 'reloadList' | 'reloadFees' };

const CATEGORIES = Object.keys(CATEGORY_LABEL) as ActivityCategory[];
const FORM_FIELDS: string[] = ['heldOn', 'startTime', 'endTime', 'category', 'title', 'content'];

const emptyForm = (): ActivityInput => ({
  heldOn: todayInTokyo(),
  startTime: '19:00',
  endTime: '21:00',
  category: 'PROGRAMMING',
  title: '',
  content: '',
});

const formOf = (a: Activity): ActivityInput => ({
  heldOn: a.heldOn,
  startTime: hhmm(a.startTime),
  endTime: hhmm(a.endTime),
  category: a.category,
  title: a.title,
  content: a.content,
});

function sameForm(a: ActivityInput, b: ActivityInput): boolean {
  return (Object.keys(a) as (keyof ActivityInput)[]).every((k) => a[k] === b[k]);
}

/** 「過ぎた」は昨日まで（今日の活動は、まだ来ていない。D-14） */
const isPast = (a: Activity): boolean => a.heldOn < todayInTokyo();

export function ActivitiesPage({ active }: { active: boolean }) {
  const [month, setMonth] = useState<string | null>(null); // 最初は次の活動の月に決める（H-1）
  const [list, setList] = useState<Activity[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>({ mode: 'none' });
  const [form, setForm] = useState<ActivityInput>(emptyForm);
  // 欄を作った時の値と版。変更の有無はこれと比べ、保存はこの版で送る（後から新しい版を読んでも、書きかけを古い版の上に黙って重ねない。#30 のレビュー）
  const [base, setBase] = useState<{ form: ActivityInput; version: number | null }>(() => ({ form: emptyForm(), version: null }));
  const [fieldErrors, setFieldErrors] = useState<ActivityFieldErrors>({});
  const [bar, setBar] = useState<Bar | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 選んだ活動の月の会費（F-4）。出欠の表の横に出す
  const [fees, setFees] = useState<FeeMonth | null>(null);
  const [paying, setPaying] = useState<Paying | null>(null);
  const [feesError, setFeesError] = useState<string | null>(null);
  const [feeReload, setFeeReload] = useState(0); // 増やすと、会費だけを読み直す（活動の欄の書きかけは残す）

  const dirty = selection.mode !== 'none' && !sameForm(form, base.form);

  // 出欠の表が新しくなるたび（選ぶ・欠席・中止・タブから戻る）に、その月の会費も読み直す。最後に始めた分だけを入れる
  const shownDetail = selection.mode === 'edit' ? selection.detail : null;
  const feeSeq = useRef(0);
  const feeActivityId = useRef<number | null>(null);
  useEffect(() => {
    const seq = ++feeSeq.current;
    const id = shownDetail ? shownDetail.activity.id : null;
    if (id !== feeActivityId.current) setPaying(null); // 別の活動を選んだら、受け取りの途中は閉じる
    feeActivityId.current = id;
    if (!shownDetail) {
      setFees(null);
      setFeesError(null);
      return;
    }
    const month = monthOf(shownDetail.activity.heldOn);
    const inTable = new Set(shownDetail.attendances.map((t) => t.memberId));
    void getFeeMonth(month).then(
      (fresh) => {
        if (seq !== feeSeq.current) return;
        setFees(fresh);
        setFeesError(null);
        // 他で記録済みになった人・この活動の対象から外れた人（休止など）の欄は閉じる。開いたままだと、ほかの「受け取る」も押せなくなる
        setPaying((p) => (p && inTable.has(p.memberId) && canPay(fresh, p.memberId) ? p : null));
      },
      (e: unknown) => {
        // 会費が読めなくても、出欠は使えるようにする。理由と「もう一度読み込む」を出す
        if (seq !== feeSeq.current) return;
        setFees(null);
        setPaying(null);
        setFeesError(e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);
      },
    );
  }, [shownDetail, feeReload]);

  // 待っている間に変わる値は、最新を ref で読む
  const formRef = useRef(form);
  formRef.current = form;
  const baseRef = useRef(base);
  baseRef.current = base;
  // 利用者が自分で活動を選んだか「追加」を押したら、開いた時の自動の選択はしない
  const userChose = useRef(false);
  // 詳細を入れ替えるたびに増やす。読み直しの結果が、その後の操作より古ければ捨てる
  const detailSeq = useRef(0);

  // 一覧は、いつ始めても今の月で読み、最後に始めた分の結果だけを入れる（#22 と同じ守り）
  const monthRef = useRef(month);
  const listSeq = useRef(0);
  const reloadList = useCallback(async () => {
    const target = monthRef.current;
    if (!target) return;
    const seq = ++listSeq.current;
    try {
      const data = await listActivities(target);
      if (seq !== listSeq.current) return;
      setList(data);
      setListError(null);
    } catch (e) {
      if (seq !== listSeq.current) return;
      setListError(e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);
    }
  }, []);

  useEffect(() => {
    monthRef.current = month;
    void reloadList();
  }, [month, reloadList]);

  // 開いた時: 次の活動の月を開き、その活動を選ぶ（H-1）。無ければ今月
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const next = await nextActivity();
        if (cancelled) return;
        if (next) {
          setMonth(monthOf(next.heldOn));
          const detail = await getActivity(next.id);
          if (!cancelled && !userChose.current) openDetail(detail);
        } else {
          setMonth(monthOf(todayInTokyo()));
        }
      } catch {
        if (!cancelled) setMonth(monthOf(todayInTokyo()));
      }
    })();
    return () => {
      cancelled = true;
    };
    // 開いた時に 1 回だけ
  }, []);

  // ほかのタブ（メンバー）から戻った時: 一覧と出欠の表を読み直す（対象者が変わっていることがある。A-6）
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) {
      void reloadList();
      if (selection.mode === 'edit') void refreshDetail(selection.detail.activity.id);
    }
    wasActive.current = active;
    // selection の変化では動かさない（タブが切り替わった時だけ）
  }, [active]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function okToLeave(): boolean {
    return !dirty || window.confirm('保存していない変更があります。捨てて移りますか？');
  }

  function resetMessages() {
    setFieldErrors({});
    setBar(null);
    setDone(null);
  }

  function select(next: Selection) {
    detailSeq.current += 1;
    setSelection(next);
  }

  function startForm(f: ActivityInput, version: number | null) {
    setForm(f);
    setBase({ form: f, version });
  }

  function openDetail(detail: ActivityDetail) {
    select({ mode: 'edit', detail });
    startForm(formOf(detail.activity), detail.activity.version);
    resetMessages();
  }

  function openNew() {
    userChose.current = true;
    select({ mode: 'new' });
    startForm(emptyForm(), null);
    resetMessages();
  }

  /**
   * 出欠と人数を新しくする。書きかけが無ければ、欄も新しい版で作り直す。
   * 書きかけがあれば欄と版はそのまま（保存すると古い版で送られ、他の画面の変更を黙って消さずに断られる）
   */
  function applyDetail(detail: ActivityDetail) {
    select({ mode: 'edit', detail });
    if (sameForm(formRef.current, baseRef.current.form)) startForm(formOf(detail.activity), detail.activity.version);
  }

  async function refreshDetail(id: number) {
    const seq = ++detailSeq.current;
    try {
      const detail = await getActivity(id);
      if (seq === detailSeq.current) applyDetail(detail);
    } catch (e) {
      if (seq === detailSeq.current) showFailure(e);
    }
  }

  function showFailure(e: unknown) {
    if (!(e instanceof ApiFailure)) {
      setBar({ message: NETWORK_MESSAGE });
      return;
    }
    if (e.kind === 'validation' && Object.keys(e.fieldErrors).some((k) => FORM_FIELDS.includes(k))) {
      setFieldErrors(e.fieldErrors);
      return;
    }
    if (e.kind === 'stale') setBar({ message: e.message, action: 'reloadDetail' });
    else if (e.kind === 'notFound') setBar({ message: e.message, action: 'reloadList' });
    else if (e.kind === 'rule') setBar({ message: e.message, action: 'reloadDetail' });
    else setBar({ message: e.message });
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setDone(null);
    try {
      await task();
    } catch (e) {
      showFailure(e);
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const errors = validateActivity(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const input = normalizeActivity(form);
    const editing = selection.mode === 'edit' ? selection.detail.activity : null;
    const version = base.version;
    void run(async () => {
      const saved =
        editing ? await updateActivity(editing.id, version ?? editing.version, input) : await createActivity(input);
      openDetail(saved);
      setDone(editing ? '保存しました' : '追加しました');
      if (monthOf(saved.activity.heldOn) !== monthRef.current) setMonth(monthOf(saved.activity.heldOn));
      else await reloadList();
    });
  }

  function toggleCancelled(a: Activity) {
    if (!a.cancelled && !window.confirm('中止にします。後で外せます。中止の間は、出欠を変えられません。')) return;
    void run(async () => {
      applyDetail(await changeCancelled(a.id, a.version, !a.cancelled));
      setBar(null);
      setDone(a.cancelled ? '中止を外しました' : '中止にしました');
      await reloadList();
    });
  }

  function toggleAbsent(a: Activity, memberId: number, absent: boolean) {
    void run(async () => {
      applyDetail(await changeAbsent(a.id, memberId, absent));
      setBar(null);
      await reloadList();
    });
  }

  /** 会費の受け取りを始める。過ぎた活動なら活動の日、今日か先なら今日を、受け取った日の初めの値にする */
  function startPaying(a: Activity, memberId: number) {
    const today = todayInTokyo();
    setPaying({ memberId, receivedOn: a.heldOn < today ? a.heldOn : today, error: null });
    setBar(null);
    setDone(null);
  }

  /** 会費の受け取りを記録する（F-4）。対象の月は、この活動の月 */
  function savePayment(memberId: number, name: string) {
    if (!paying || !fees) return;
    const error = validateReceivedOn(paying.receivedOn, todayInTokyo());
    if (error) {
      setPaying({ ...paying, error });
      return;
    }
    const { receivedOn } = paying;
    const target = fees.month;
    const { monthlyFee, feeVersion } = fees;
    void run(async () => {
      try {
        const fresh = await recordPayment(memberId, target, receivedOn, feeVersion);
        ++feeSeq.current; // 前に始めた読み込みの結果で、記録の後の会費を上書きしない
        setFees(fresh);
        setPaying(null);
        setBar(null);
        setDone(`${name} さんの ${formatMonth(target)}の会費 ${formatYen(monthlyFee)} を記録しました`);
      } catch (e) {
        if (e instanceof ApiFailure && e.kind === 'validation' && e.fieldErrors.receivedOn) {
          setPaying((p) => p && { ...p, error: e.fieldErrors.receivedOn ?? null });
          return;
        }
        if (e instanceof ApiFailure && (e.kind === 'stale' || e.kind === 'rule' || e.kind === 'notFound')) {
          // もう記録されている・古い月会費・集めない月・メンバーが消された: 出欠と会費だけを読み直せば正しくなる
          // （活動の読み直しや一覧の読み直しにすると、活動の書きかけが消えたり、活動の選択が外れたりする。レビューの指摘）
          setBar({ message: e.message, action: 'reloadFees' });
          return;
        }
        throw e; // 通信切れなどは、ほかの操作と同じ帯に出す
      }
    });
  }

  function remove(a: Activity) {
    if (!window.confirm(`「${a.title}」を消します。出欠も一緒に消えます。元に戻せません。\n行わない活動は「中止にする」で残せます。`)) {
      return;
    }
    void run(async () => {
      await deleteActivity(a.id, a.version);
      select({ mode: 'none' });
      resetMessages();
      setDone('消しました');
      await reloadList();
    });
  }

  function onBarAction() {
    if (!bar?.action) return;
    if (bar.action === 'reloadFees' && selection.mode === 'edit') {
      // 出欠の表と会費を読み直す。活動の欄の書きかけは残す（applyDetail）
      const id = selection.detail.activity.id;
      setBar(null);
      setPaying(null);
      void refreshDetail(id);
      return;
    }
    if (bar.action === 'reloadList' || selection.mode !== 'edit') {
      void run(async () => {
        select({ mode: 'none' });
        resetMessages();
        await reloadList();
      });
      return;
    }
    const id = selection.detail.activity.id;
    void run(async () => {
      openDetail(await getActivity(id));
      await reloadList();
    });
  }

  const selectedId = selection.mode === 'edit' ? selection.detail.activity.id : null;

  return (
    <div className="cols">
      <section className="left" aria-label="活動の一覧">
        <div className="left-head">
          <span>
            <button
              type="button"
              className="btn quiet"
              aria-label="前の月"
              disabled={!month}
              onClick={() => month && setMonth(shiftMonth(month, -1))}
            >
              ◀
            </button>{' '}
            {month ? formatMonth(month) : '…'}{' '}
            <button
              type="button"
              className="btn quiet"
              aria-label="次の月"
              disabled={!month}
              onClick={() => month && setMonth(shiftMonth(month, 1))}
            >
              ▶
            </button>
          </span>
          <button type="button" className="btn main" disabled={busy} onClick={() => okToLeave() && openNew()}>
            ＋ 追加
          </button>
        </div>
        <ActivityList
          list={list}
          listError={listError}
          selectedId={selectedId}
          onSelect={(a) => {
            if (!okToLeave()) return;
            userChose.current = true;
            void run(async () => openDetail(await getActivity(a.id)));
          }}
          onRetry={() => void reloadList()}
        />
      </section>

      <section className="right" aria-label="活動の詳細">
        {bar && (
          <FailureBar
            message={bar.action === 'reloadDetail' && dirty ? `${bar.message}（読み直すと、この画面で書いた内容は消えます）` : bar.message}
            actionLabel={
              bar.action === 'reloadDetail'
                ? '読み直す'
                : bar.action === 'reloadList'
                  ? '一覧を読み直す'
                  : bar.action === 'reloadFees'
                    ? '出欠と会費を読み直す'
                    : undefined
            }
            onAction={onBarAction}
            disabled={busy}
          />
        )}
        {selection.mode === 'none' ? (
          <div className="empty">
            {done && <p>{done}</p>}
            <p>
              {list?.length === 0 ? 'この月の活動はまだありません。' : '左の一覧から活動を選ぶか、「＋ 追加」を押してください。'}
            </p>
            <button type="button" className="btn main" disabled={busy} onClick={openNew}>
              ＋ 活動を追加
            </button>
          </div>
        ) : (
          <>
            {selection.mode === 'edit' ? (
              <DetailHeading a={selection.detail.activity} />
            ) : (
              <h2>活動を追加</h2>
            )}
            <ActivityForm
              form={form}
              errors={fieldErrors}
              disabled={busy}
              onChange={(f) => {
                setForm(f);
                setDone(null);
              }}
            />
            <div className="actions">
              <button type="button" className="btn main" disabled={busy || !dirty} onClick={save}>
                {selection.mode === 'new' ? '追加する' : '保存'}
              </button>
              {busy && <span className="gray">送っています…</span>}
              {done && !busy && (
                <span className="ok" role="status">
                  {done}
                </span>
              )}
              {dirty && !busy && <span className="yellow">保存していない変更があります</span>}
            </div>
            {selection.mode === 'new' && <p className="note">追加すると、在籍のメンバー全員が「参加予定」になります。</p>}
            {selection.mode === 'edit' && (
              <>
                <AttendanceTable
                  detail={selection.detail}
                  busy={busy}
                  onToggle={toggleAbsent}
                  fees={fees}
                  feesError={feesError}
                  onRetryFees={() => setFeeReload((n) => n + 1)}
                  paying={paying}
                  onStartPaying={(memberId) => startPaying(selection.detail.activity, memberId)}
                  onChangeDate={(receivedOn) => setPaying((p) => p && { ...p, receivedOn, error: null })}
                  onSavePayment={savePayment}
                  onCancelPaying={() => setPaying(null)}
                />
                <ManageBox a={selection.detail.activity} busy={busy} onCancel={toggleCancelled} onDelete={remove} />
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function DetailHeading({ a }: { a: Activity }) {
  return (
    <h2>
      {formatDay(a.heldOn)} {hhmm(a.startTime)}〜{hhmm(a.endTime)} {CATEGORY_LABEL[a.category]}「{a.title}」{' '}
      {a.cancelled && <span className="gray">（中止）</span>}
      {!a.cancelled && isPast(a) && <span className="gray">（過ぎた活動）</span>}
    </h2>
  );
}

type ListProps = {
  list: Activity[] | null;
  listError: string | null;
  selectedId: number | null;
  onSelect: (a: Activity) => void;
  onRetry: () => void;
};

function ActivityList({ list, listError, selectedId, onSelect, onRetry }: ListProps) {
  if (listError) {
    return (
      <div style={{ padding: 10 }}>
        <div className="err" role="alert">
          {listError}
        </div>
        <button type="button" className="btn" onClick={onRetry}>
          もう一度読み込む
        </button>
      </div>
    );
  }
  if (list === null) return <p className="gray" style={{ padding: 10 }}>読み込み中…</p>;
  if (list.length === 0) return <p className="gray" style={{ padding: 10 }}>この月の活動はありません</p>;
  return (
    <ul className="rows">
      {list.map((a) => (
        <li key={a.id}>
          <button
            type="button"
            className={`item${a.cancelled ? ' cancel' : isPast(a) ? ' past' : ''}`}
            aria-current={a.id === selectedId}
            onClick={() => onSelect(a)}
          >
            <span className="item-title">
              {formatDay(a.heldOn)} {hhmm(a.startTime)} {a.title}
            </span>
            <small>
              {a.cancelled
                ? '中止'
                : `${CATEGORY_LABEL[a.category]}・出席予定 ${a.attendingCount} 人／欠席 ${a.absentCount} 人${isPast(a) ? '・過ぎた' : ''}`}
            </small>
          </button>
        </li>
      ))}
    </ul>
  );
}

type FormProps = {
  form: ActivityInput;
  errors: ActivityFieldErrors;
  disabled: boolean;
  onChange: (f: ActivityInput) => void;
};

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <div id={id} className="err">
      {message}
    </div>
  ) : null;
}

function ActivityForm({ form, errors, disabled, onChange }: FormProps) {
  const field = (name: keyof ActivityInput) => ({
    id: `activity-${name}`,
    disabled,
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `activity-${name}-err` : undefined,
  });
  return (
    <div>
      <div className="inline-fields">
        <div>
          <label htmlFor="activity-heldOn">日付（必須）</label>
          <input type="date" {...field('heldOn')} value={form.heldOn} onChange={(e) => onChange({ ...form, heldOn: e.target.value })} />
          <FieldError id="activity-heldOn-err" message={errors.heldOn} />
        </div>
        <div>
          <label htmlFor="activity-startTime">開始（15 分ごと）</label>
          <input
            type="time"
            step={900}
            {...field('startTime')}
            value={form.startTime}
            onChange={(e) => onChange({ ...form, startTime: e.target.value })}
          />
          <FieldError id="activity-startTime-err" message={errors.startTime} />
        </div>
        <div>
          <label htmlFor="activity-endTime">終了</label>
          <input
            type="time"
            step={900}
            {...field('endTime')}
            value={form.endTime}
            onChange={(e) => onChange({ ...form, endTime: e.target.value })}
          />
          <FieldError id="activity-endTime-err" message={errors.endTime} />
        </div>
        <div>
          <label htmlFor="activity-category">種類</label>
          <select
            {...field('category')}
            value={form.category}
            onChange={(e) => onChange({ ...form, category: e.target.value as ActivityCategory })}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <label htmlFor="activity-title">題名（必須、{TITLE_MAX} 文字まで）</label>
      <input className="name" {...field('title')} value={form.title} onChange={(e) => onChange({ ...form, title: e.target.value })} />
      <FieldError id="activity-title-err" message={errors.title} />

      <label htmlFor="activity-content">内容</label>
      <textarea {...field('content')} value={form.content} onChange={(e) => onChange({ ...form, content: e.target.value })} />
      <div className={form.content.length > CONTENT_MAX ? 'count red' : 'count'}>
        {form.content.length.toLocaleString('ja-JP')} / {CONTENT_MAX.toLocaleString('ja-JP')} 文字
      </div>
      <FieldError id="activity-content-err" message={errors.content} />
    </div>
  );
}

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
};

function AttendanceTable(props: TableProps) {
  const { detail, busy, onToggle, fees, paying } = props;
  const a = detail.activity;
  // 会費は、表に出ている月（活動の月）の分だけを使う
  const monthFees = fees && fees.month === monthOf(a.heldOn) ? fees : null;
  return (
    <div className="box">
      <h3>
        出欠: 出席予定 {a.attendingCount} 人／欠席 {a.absentCount} 人（対象 {a.targetCount} 人）
      </h3>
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
        <table>
          <thead>
            <tr>
              <th>名前</th>
              <th>出欠</th>
              <th>{Number(a.heldOn.slice(5, 7))} 月の会費</th>
            </tr>
          </thead>
          <tbody>
            {detail.attendances.map((t) => (
              <tr key={t.memberId}>
                <td>
                  {t.name}
                  {t.memberStatus !== 'ACTIVE' && <span className="gray">（今は{STATUS_LABEL[t.memberStatus]}）</span>}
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
                  <span className={t.absent ? 'red' : 'gray'}>{t.absent ? '欠席' : '参加予定'}</span>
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
    </div>
  );
}

type ManageProps = {
  a: Activity;
  busy: boolean;
  onCancel: (a: Activity) => void;
  onDelete: (a: Activity) => void;
};

function ManageBox({ a, busy, onCancel, onDelete }: ManageProps) {
  return (
    <div className="box">
      <h3>中止・削除</h3>
      <button type="button" className={a.cancelled ? 'btn' : 'btn danger'} disabled={busy} onClick={() => onCancel(a)}>
        {a.cancelled ? '中止を外す' : '中止にする'}
      </button>{' '}
      {!isPast(a) && (
        <button type="button" className="btn quiet" disabled={busy} onClick={() => onDelete(a)}>
          この活動を消す
        </button>
      )}
      <div className="note">
        中止にしても記録は残り、出席の集計には入りません。
        {isPast(a) ? '過ぎた活動は消せません。' : '消すのは、登録の間違いのときだけにしてください。'}
      </div>
    </div>
  );
}
