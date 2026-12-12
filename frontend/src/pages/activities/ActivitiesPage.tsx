// 活動と出欠の画面（要件定義書 2.3・H-1・5 章、screen-design.md の案 2）。#30
// 左に月の一覧、右に選んだ活動の内容（「編集」で直す。#135）・中止・出欠の表。別のページに移らない。
import { useCallback, useEffect, useRef, useState } from 'react';
import {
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
  type ActivityDetail,
  type ActivityInput,
} from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { getFeeMonth, recordPayment, type FeeMonth } from '../../api/fees';
import { awayMessage } from '../../components/awayMessage';
import { DirtyNote, saveClass } from '../../components/DirtyNote';
import { FailureBar } from '../../components/FailureBar';
import { canPay, type Paying } from '../../components/PayForm';
import { formatDay, formatMonth, formatYen,monthOf, shiftMonth, todayInTokyo } from '../../format';
import { validateReceivedOn } from '../fees/validate';
import { ActivityForm } from './ActivityForm';
import { ActivityList } from './ActivityList';
import { ActivityView } from './ActivityView';
import { AttendanceTable } from './AttendanceTable';
import { DetailHeading } from './DetailHeading';
import type { FoldState } from './Fold';
import { ManageBox } from './ManageBox';
import { NoteBox } from './NoteBox';
import { NoteSearch } from './NoteSearch';
import { VenueBox } from './VenueBox';
import { PrepBox } from './PrepBox';
import { normalizeActivity, validateActivity, type ActivityFieldErrors } from './validate';

type Selection = { mode: 'none' } | { mode: 'new' } | { mode: 'edit'; detail: ActivityDetail };
/** reloadFees: 会費だけを読み直す（会費の断りのとき。活動の欄の書きかけを消さない） */
type Bar = { message: string; action?: 'reloadDetail' | 'reloadList' | 'reloadFees' };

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

type PageProps = {
  active: boolean;
  /** 「気をつけること」から、この活動を開く合図 */
  jump: { id: number; n: number } | null;
  /** 書きかけがあるか（App が、帯から移る前に確かめるために読む） */
  dirtyRef: { current: boolean };
  /** 「会場の箱」から、会場のタブでこの活動の予約を開く */
  onOpenVenue: (activityId: number) => void;
};

export function ActivitiesPage({ active, jump, dirtyRef, onOpenVenue }: PageProps) {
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
  // 選んだ活動は、読むだけの表示で開く。「編集」を押した時だけ入力欄にする（#135）
  const [editing, setEditing] = useState(false);
  // 選んだ活動の月の会費（F-4）。出欠の表の横に出す
  const [fees, setFees] = useState<FeeMonth | null>(null);
  const [paying, setPaying] = useState<Paying | null>(null);
  const [feesError, setFeesError] = useState<string | null>(null);
  const [feeReload, setFeeReload] = useState(0); // 増やすと、会費だけを読み直す（活動の欄の書きかけは残す）
  const [taskReload, setTaskReload] = useState(0); // 増やすと、準備タスクを読み直す（ほかのタブから戻った時）

  const dirty = selection.mode !== 'none' && !sameForm(form, base.form);
  // メモの書きかけ（メモの箱が知らせる）。活動の欄とは別に数え、移る前の確認にだけ足す
  const [noteDirty, setNoteDirty] = useState(false);
  // 出欠・準備の折りたたみ。活動を移っても保つ（一度閉じたら、次の活動でも閉じたまま）
  const [fold, setFold] = useState<FoldState>({ attendance: true, prep: true, venue: false });
  const anyDirty = dirty || noteDirty;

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

  // 返事を待つ間に別の活動へ移ったかを、見分ける（#149）。移り始めた時に増やす
  const viewSeq = useRef(0);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  // 移った後に届いた失敗。帯（bar）と分けるのは、移った先の読み込みが終わる時に帯を消すので
  const [awayErrors, setAwayErrors] = useState<string[]>([]); // 2 つ重なっても、両方残す
  const addAwayError = (message: string) => setAwayErrors((list) => [...list, message]);
  // これから見る活動の id（追加の欄は null）。準備・メモの箱が、移ったかを見分ける
  const headingTo = useRef<number | null>(null);
  const isLeaving = (id: number) => headingTo.current !== id;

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
          // 返事が遅れる間に、帯から別の月の活動へ移っていたら、その月を上書きしない（レビューの指摘）
          setMonth((m) => m ?? monthOf(next.heldOn));
          const detail = await getActivity(next.id);
          if (!cancelled && !userChose.current) openDetail(detail);
        } else {
          setMonth((m) => m ?? monthOf(todayInTokyo()));
        }
      } catch {
        if (!cancelled) setMonth((m) => m ?? monthOf(todayInTokyo()));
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
      setTaskReload((n) => n + 1);
      if (selection.mode === 'edit') void refreshDetail(selection.detail.activity.id);
    }
    wasActive.current = active;
    // selection の変化では動かさない（タブが切り替わった時だけ）
  }, [active]);

  // 書きかけがあるかを、App が見られるようにする（帯から移る前に、タブを切り替えずに確かめるため）
  useEffect(() => {
    dirtyRef.current = anyDirty;
  }, [anyDirty, dirtyRef]);

  // 「気をつけること」の帯から来た時: その活動を開く（D-31）。書きかけの確認は、タブを切り替える前に App が済ませている。
  // 上の「タブから戻った時」の読み直しより後に書く（同じ時に動いても、こちらの結果を使うため）
  const lastJump = useRef(jump);
  useEffect(() => {
    if (!jump || jump === lastJump.current) return;
    lastJump.current = jump;
    goToActivity(jump.id);
    // 合図が来た時だけ動かす
  }, [jump]);

  // 帯や、メモを探した結果から、その活動を開く。書きかけの確認は、呼ぶ側が済ませる
  function goToActivity(id: number) {
    userChose.current = true; // 開いた時の自動の選択を、後から重ねない
    setTaskReload((n) => n + 1);
    viewSeq.current++; // 読み終わる前に保存の返事が来ても、そちらを開かない
    headingTo.current = id;
    setAwayErrors([]);
    const seq = ++detailSeq.current;
    void (async () => {
      try {
        const detail = await getActivity(id);
        if (seq !== detailSeq.current) return;
        openDetail(detail);
        setMonth(monthOf(detail.activity.heldOn));
      } catch (e) {
        if (seq === detailSeq.current) {
          const now = selectionRef.current;
          headingTo.current = now.mode === 'edit' ? now.detail.activity.id : null; // 移れなかったので、今の活動のまま
          showFailure(e);
        }
      }
      // 同じ月のままなら月の変化では読み直されない。消された活動が一覧に残らないよう、いつも読み直す
      void reloadList();
    })();
  }

  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [anyDirty]);

  function okToLeave(): boolean {
    return !anyDirty || window.confirm('保存していない変更があります。捨てて移りますか？');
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

  function startEditing() {
    setEditing(true);
    setFieldErrors({});
    setDone(null);
  }

  // 「編集」のボタンは押すと消えるので、最初の欄に移る
  useEffect(() => {
    if (editing) document.getElementById('activity-heldOn')?.focus();
  }, [editing]);

  // キーボードで「保存」「やめる」を押した時は、そのボタンが消えるので、読むだけの表示の「編集」に戻す
  const editButton = useRef<HTMLButtonElement>(null);
  const backToEditButton = useRef(false);
  useEffect(() => {
    if (!backToEditButton.current || editing || busy) return;
    backToEditButton.current = false;
    editButton.current?.focus();
  }, [editing, busy]);

  /** 編集をやめる。書きかけがあれば確かめて捨てる */
  function stopEditing(a: Activity, byKeyboard: boolean) {
    if (dirty && !window.confirm('保存していない変更があります。捨ててやめますか？')) return;
    backToEditButton.current = byKeyboard;
    startForm(formOf(a), a.version);
    setEditing(false);
    setFieldErrors({});
    setDone(null);
    // 断られた後（他の画面で変わった・消された）は、手元の内容が古いので読み直す
    if (bar?.action === 'reloadDetail' || bar?.action === 'reloadList') onBarAction();
    else if (bar?.action !== 'reloadFees') setBar(null);
  }

  function openDetail(detail: ActivityDetail) {
    headingTo.current = detail.activity.id;
    setEditing(false);
    select({ mode: 'edit', detail });
    startForm(formOf(detail.activity), detail.activity.version);
    resetMessages();
  }

  function openNew() {
    userChose.current = true;
    viewSeq.current++;
    headingTo.current = null;
    setAwayErrors([]);
    setEditing(false);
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

  /**
   * 返事の前に別の活動へ移っていた時: 画面は戻さない。同じ活動を開いている時だけ、内容を新しくする。
   * detailSeq は進めない（移り先を読んでいる途中なら、その結果が後から入る）
   */
  async function repliedAway(saved: ActivityDetail) {
    const now = selectionRef.current;
    if (now.mode === 'edit' && now.detail.activity.id === saved.activity.id) {
      setSelection({ mode: 'edit', detail: saved });
      const written = formRef.current;
      // 書きかけが無いか、書いてある内容が保存できた内容と同じなら、新しい版で欄を作り直す
      if (sameForm(written, baseRef.current.form) || sameForm(normalizeActivity(written), formOf(saved.activity))) {
        startForm(formOf(saved.activity), saved.activity.version);
      }
    } else if (now.mode === 'new') {
      // 追加の欄が残っている（移り先がまだ読めていない・読めなかった）。残すと、もう一度追加できてしまう
      setSelection({ mode: 'none' });
    }
    await reloadList();
  }

  /** task の stayed() は、送った時と同じ活動を開いたままか。sends は、保存などを送る操作か（読むだけなら false） */
  async function run(task: (stayed: () => boolean) => Promise<void>, sends = true) {
    if (busy) return;
    setBusy(true);
    setDone(null);
    setAwayErrors([]);
    const view = viewSeq.current;
    const shown = selection.mode === 'edit' ? selection.detail.activity : form;
    const what = `${formatDay(shown.heldOn)} ${shown.title.trim()}`;
    const stayed = () => viewSeq.current === view;
    try {
      await task(stayed);
    } catch (e) {
      if (stayed()) showFailure(e);
      else if (sends) {
        addAwayError(awayMessage(e, what));
        void reloadList();
      }
    } finally {
      setBusy(false);
    }
  }

  function save(byKeyboard: boolean) {
    const errors = validateActivity(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const input = normalizeActivity(form);
    const target = selection.mode === 'edit' ? selection.detail.activity : null;
    const version = base.version;
    void run(async (stayed) => {
      const saved =
        target ? await updateActivity(target.id, version ?? target.version, input) : await createActivity(input);
      if (!stayed()) return repliedAway(saved);
      backToEditButton.current = byKeyboard;
      openDetail(saved);
      setDone(target ? '保存しました' : '追加しました');
      if (monthOf(saved.activity.heldOn) !== monthRef.current) setMonth(monthOf(saved.activity.heldOn));
      else await reloadList();
    });
  }

  function toggleCancelled(a: Activity) {
    if (!a.cancelled && !window.confirm('中止にします。後で外せます。中止の間は、出欠を変えられません。')) return;
    void run(async (stayed) => {
      const saved = await changeCancelled(a.id, a.version, !a.cancelled);
      if (!stayed()) return repliedAway(saved);
      applyDetail(saved);
      setBar(null);
      setDone(a.cancelled ? '中止を外しました' : '中止にしました');
      await reloadList();
    });
  }

  function toggleAbsent(a: Activity, memberId: number, absent: boolean) {
    void run(async (stayed) => {
      const saved = await changeAbsent(a.id, memberId, absent);
      if (!stayed()) return repliedAway(saved);
      applyDetail(saved);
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
    void run(async (stayed) => {
      try {
        const fresh = await recordPayment(memberId, target, receivedOn, feeVersion);
        if (!stayed()) {
          // 返事の会費は前の活動の月の分なので、そのまま入れない。今の活動の月を読み直す
          setFeeReload((n) => n + 1);
          return;
        }
        ++feeSeq.current; // 前に始めた読み込みの結果で、記録の後の会費を上書きしない
        setFees(fresh);
        setPaying(null);
        setBar(null);
        setDone(`${name} さんの ${formatMonth(target)}の会費 ${formatYen(monthlyFee)} を記録しました`);
      } catch (e) {
        // 移った先の欄や帯には出さない
        if (!stayed()) {
          addAwayError(awayMessage(e, `${name} さんの ${formatMonth(target)}の会費`));
          void reloadList();
          return;
        }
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
    if (!window.confirm(`「${a.title}」を消します。出欠・準備・メモも一緒に消えます。元に戻せません。\n行わない活動は「中止にする」で残せます。`)) {
      return;
    }
    void run(async (stayed) => {
      await deleteActivity(a.id, a.version);
      // 別の活動へ移っていたら、そのまま。消した活動を開いている時は閉じる
      const now = selectionRef.current;
      if (stayed()) {
        select({ mode: 'none' });
        resetMessages();
        setDone('消しました');
      } else if (now.mode === 'edit' && now.detail.activity.id === a.id) {
        setSelection({ mode: 'none' });
      }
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
    void run(async (stayed) => {
      const detail = await getActivity(id);
      if (!stayed()) return;
      openDetail(detail);
      await reloadList();
    }, false);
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
            <button
              type="button"
              className="btn now"
              disabled={!month || month === monthOf(todayInTokyo())}
              onClick={() => setMonth(monthOf(todayInTokyo()))}
            >
              今月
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
            // 箱（準備・メモ）の送信中に移ることがある（run が受け付ける時だけ、移り先を覚える）
            if (!busy) headingTo.current = a.id;
            void run(async (stayed) => {
              const detail = await getActivity(a.id);
              if (stayed()) openDetail(detail); // 読んでいる間に帯から移っていたら、そちらを残す
            }, false);
          }}
          onRetry={() => void reloadList()}
        />
        <NoteSearch
          onOpen={(id) => {
            if (okToLeave()) goToActivity(id);
          }}
        />
      </section>

      <section className="right" aria-label="活動の詳細">
        {awayErrors.map((message, i) => (
          <FailureBar
            key={`${i}-${message}`}
            message={message}
            actionLabel="閉じる"
            onAction={() => setAwayErrors((list) => list.filter((_, n) => n !== i))}
          />
        ))}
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
            {/* タイトルの横に「編集」（読むだけの時）か、書きかけの知らせ（直している・追加している時）を置く（D-70） */}
            <div className="title-row">
              {selection.mode === 'edit' ? (
                <DetailHeading a={selection.detail.activity} />
              ) : (
                <h2 className="detail-title">活動を追加</h2>
              )}
              {selection.mode === 'edit' && !editing ? (
                <>
                  <button type="button" ref={editButton} className="btn" disabled={busy} onClick={startEditing}>
                    編集
                  </button>
                  {busy && <span className="gray">送っています…</span>}
                  {done && !busy && (
                    <span className="ok" role="status">
                      {done}
                    </span>
                  )}
                </>
              ) : (
                <DirtyNote dirty={dirty} />
              )}
            </div>
            {selection.mode === 'edit' && !editing ? (
              <ActivityView a={selection.detail.activity} />
            ) : (
              <>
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
                  <button type="button" className={saveClass(dirty)} disabled={busy || !dirty} onClick={(e) => save(e.detail === 0)}>
                    {selection.mode === 'new' ? '追加する' : '保存'}
                  </button>
                  {selection.mode === 'edit' && (
                    <button type="button" className="btn quiet" disabled={busy} onClick={(e) => stopEditing(selection.detail.activity, e.detail === 0)}>
                      やめる
                    </button>
                  )}
                  {busy && <span className="gray">送っています…</span>}
                  {done && !busy && (
                    <span className="ok" role="status">
                      {done}
                    </span>
                  )}
                </div>
              </>
            )}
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
                  open={fold.attendance}
                  onOpenChange={(open) => setFold((f) => ({ ...f, attendance: open }))}
                />
                <PrepBox
                  open={fold.prep}
                  onOpenChange={(open) => setFold((f) => ({ ...f, prep: open }))}
                  key={`prep-${selection.detail.activity.id}`}
                  activity={selection.detail.activity}
                  reloadSignal={taskReload}
                  onChanged={() => void reloadList()}
                  isLeaving={isLeaving}
                  onAwayError={addAwayError}
                />
                <VenueBox
                  key={`venue-${selection.detail.activity.id}`}
                  activity={selection.detail.activity}
                  reloadSignal={taskReload}
                  open={fold.venue}
                  onOpenChange={(open) => setFold((f) => ({ ...f, venue: open }))}
                  onOpenVenue={onOpenVenue}
                />
                <NoteBox
                  key={`note-${selection.detail.activity.id}`}
                  activity={selection.detail.activity}
                  reloadSignal={taskReload}
                  onDirtyChange={setNoteDirty}
                  isLeaving={isLeaving}
                  onAwayError={addAwayError}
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
