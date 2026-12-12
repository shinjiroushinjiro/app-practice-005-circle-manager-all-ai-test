// 会場のタブ（要件定義書 2.7 の R-1〜R-4・R-6、D-39〜D-44。案 A: 左に月の一覧、右にフォーム）。#68・#72
// 左の一覧は、自分たちの予約・他団体の予約・施設の利用不可日を 1 つに並べる。追加の時に、右で 3 つから選ぶ。
// 警告（R-5・R-7）は、保存の前に API へ問い合わせて黄色で出す。空きの表（R-8）は右の上（#74）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getActivity, hhmm, listActivities, type Activity } from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import {
  changeReservationStatus,
  createReservation,
  listActivityReservations,
  listClosedDays,
  listOtherReservations,
  listReservations,
  listRooms,
  updateReservation,
  type ClosedDay,
  type OtherReservation,
  type Reservation,
  type ReservationStatus,
  type Room,
} from '../../api/reservations';
import { awayMessage } from '../../components/awayMessage';
import { DirtyNote, saveClass } from '../../components/DirtyNote';
import { FailureBar } from '../../components/FailureBar';
import { formatDay, formatMonth, formatYen, monthOf, shiftDay, shiftMonth, timeInTokyo, todayInTokyo } from '../../format';
import { useNow } from '../../useNow';
import { ClosedPanel } from './ClosedPanel';
import { DayTable, type DayPick } from './DayTable';
import { OtherPanel, type OtherFill } from './OtherPanel';
import { ReservationForm } from './ReservationForm';
import { ReservationList } from './ReservationList';
import { useReservationCheck } from './useReservationCheck';
import { isTaken, WarningNote } from './WarningNote';
import {
  STATUS_ACTION,
  STATUS_LABEL,
  emptyForm,
  entryKey,
  isActive,
  nextStatuses,
  sameForm,
  sortEntries,
  statusChangeMessage,
  toInput,
  validateReservation,
  type ReservationErrors,
  type Entry,
  type ReservationForm as Form,
} from './reservation';

/**
 * 右に出すもの。new・edit は自分たちの予約、other は他団体の予約、closed は利用不可日（item が null なら新しく記録）。
 * 何も開いていない時は new（予約の追加の欄）を出す（D-67・#160）
 */
type Selection =
  | { mode: 'new' }
  | { mode: 'edit'; reservation: Reservation }
  | { mode: 'other'; item: OtherReservation | null }
  | { mode: 'closed'; item: ClosedDay | null };
type Bar = { message: string; reload: boolean };
/** 別の欄へ移った後に届いた、成功の中身。saved が null は、消した */
type AwayChange =
  | { kind: 'own'; saved: Reservation }
  | { kind: 'other'; id: number; saved: OtherReservation | null }
  | { kind: 'closed'; id: number };

/** 追加した内容を見せてから、追加の欄へ戻すまでの時間（D-70） */
const RETURN_MS = 2500;

type Kind = 'own' | 'other' | 'closed';
/** 追加した直後の控え。view はその時の欄、text は戻った後に出す知らせ */
type Back = { view: number; kind: Kind; text: string };
const ADD_TITLE: Record<Kind, string> = { own: '予約を追加', other: '他団体の予約を記録', closed: '施設の利用不可日を記録' };

type Props = {
  active: boolean;
  /** 活動の詳細の「会場の箱」から来た合図（n は同じ活動をもう一度押した時も動くため） */
  jump: { activityId: number; n: number } | null;
  /** 確定の予約の「経費に入れる」を押した時（収支のタブで、入った状態の経費の登録を開く。E-2） */
  onAddExpense: (r: Reservation) => void;
};

const messageOf = (e: unknown): string => (e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);

const formOf = (r: Reservation): Form => ({
  roomId: String(r.roomId),
  reservedOn: r.reservedOn,
  startTime: hhmm(r.startTime),
  endTime: hhmm(r.endTime),
});

export function VenuePage({ active, jump, onAddExpense }: Props) {
  const [month, setMonth] = useState(() => monthOf(todayInTokyo()));
  const [rooms, setRooms] = useState<Room[]>([]);
  const [list, setList] = useState<Reservation[] | null>(null);
  const [others, setOthers] = useState<OtherReservation[]>([]);
  const [closedDays, setClosedDays] = useState<ClosedDay[]>([]);
  const [panelDirty, setPanelDirty] = useState(false); // 他団体・利用不可日の欄の書きかけ（欄が知らせる）
  const [otherBusy, setOtherBusy] = useState(false); // 他団体の欄が送っている最中か（欄が知らせる）
  const [listError, setListError] = useState<string | null>(null);
  const [activities, setActivities] = useState<Activity[] | null>(null);
  const [selection, setSelection] = useState<Selection>({ mode: 'new' });
  const [activityId, setActivityId] = useState('');
  const [form, setForm] = useState<Form>(emptyForm);
  const [base, setBase] = useState<Form>(emptyForm);
  const [errors, setErrors] = useState<ReservationErrors>({});
  const [activityError, setActivityError] = useState<string | undefined>(undefined);
  const [bar, setBar] = useState<Bar | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const now = useNow();
  const today = todayInTokyo(now);
  // 表の日付。自分で選ぶまでは今日で、22 時を過ぎたら明日（D-71）
  const [chosenDate, setTableDate] = useState<string | null>(null);
  const tableDate = chosenDate ?? (timeInTokyo(now) >= '22:00' ? shiftDay(today, 1) : today);
  // 表をなぞって時間を決めた後は、活動を選んでも、その時間を活動の値で上書きしない
  const dragged = useRef(false);
  // 表をなぞって決めた時間（他団体の予約の入力欄へ渡す。nonce が増えるたびに入れ直す）
  const [otherFill, setOtherFill] = useState<OtherFill | null>(null);
  // 他団体・利用不可日の欄の「リセット」で、欄を作り直すための番号
  const [resetCount, setResetCount] = useState(0);
  const [back, setBack] = useState<Back | null>(null); // 追加の欄へ戻る予定
  const [added, setAdded] = useState<string | null>(null); // 戻った後に出す「追加しました」

  const listSeq = useRef(0);
  // 右の欄を開き直すたびに増える。返事が届いた時に、まだ同じ欄かを確かめる（#145）
  const viewSeq = useRef(0);
  const monthRef = useRef(month);
  monthRef.current = month;

  const dirty =
    selection.mode === 'new'
      ? activityId !== '' || !sameForm(form, base)
      : selection.mode === 'edit'
        ? !sameForm(form, base)
        : panelDirty;
  const onPanelDirty = useCallback((d: boolean) => setPanelDirty(d), []);
  // 遅れて届いた返事の処理が、今の画面を読むための控え
  const latest = useRef({ selection, dirty, form, activityId });
  latest.current = { selection, dirty, form, activityId };

  // 部屋は変わらない（4 つで固定）。最初に 1 回だけ読む
  useEffect(() => {
    let alive = true;
    listRooms().then(
      (r) => alive && setRooms(r),
      () => undefined, // 読めなくても一覧は使える。登録の欄で部屋が出ない時は、読み直せば直る
    );
    return () => {
      alive = false;
    };
  }, [reloadCount]);

  // 月の予約と、活動の選び肢（この月と次の月の、中止でない活動）
  useEffect(() => {
    const mine = ++listSeq.current;
    setListError(null);
    // 3 種類を一緒に読む（一部だけ新しい、という一覧を出さない）
    Promise.all([listReservations(month), listOtherReservations(month), listClosedDays(month)]).then(
      ([own, other, closed]) => {
        if (mine !== listSeq.current) return;
        setList(own);
        setOthers(other);
        setClosedDays(closed);
      },
      (e: unknown) => {
        if (mine === listSeq.current) setListError(messageOf(e));
      },
    );
    Promise.all([listActivities(month), listActivities(shiftMonth(month, 1))]).then(
      ([a, b]) => {
        if (mine === listSeq.current) setActivities([...a, ...b].filter((x) => !x.cancelled));
      },
      () => {
        if (mine === listSeq.current) setActivities([]);
      },
    );
  }, [month, reloadCount]);

  // ほかのタブから戻った時は、読み直す（活動が消された・中止にされた など）
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) setReloadCount((n) => n + 1);
    wasActive.current = active;
  }, [active]);

  // 「活動の詳細の会場の箱」から来た時: その活動の予約（有効なものを先に、なければ一番新しいもの）を開く
  const lastJump = useRef(jump);
  useEffect(() => {
    if (!jump || jump === lastJump.current) return;
    lastJump.current = jump;
    // 書きかけがあれば、消す前に確かめる。やめたら、会場のタブの書きかけを残す
    if (!okToLeave()) return;
    const view = viewSeq.current;
    // 読んでいる間に、別の欄を開いたか、出ている欄に書き始めたら、そのままにする（書いた内容を消さない）
    const before = latest.current;
    const moved = () => viewSeq.current !== view || latest.current.form !== before.form || latest.current.activityId !== before.activityId;
    void (async () => {
      try {
        const rs = await listActivityReservations(jump.activityId);
        if (moved()) return;
        const target = rs.find((r) => isActive(r.status)) ?? rs[rs.length - 1];
        if (!target) {
          // 予約がまだ無い活動: その活動を選んだ「予約を追加」を開く（日付と時刻は活動の値）
          const { activity } = await getActivity(jump.activityId);
          if (moved()) return;
          openNew();
          setActivityId(String(activity.id));
          setForm({ roomId: '', reservedOn: activity.heldOn, startTime: hhmm(activity.startTime), endTime: hhmm(activity.endTime) });
          return;
        }
        setMonth(monthOf(target.reservedOn));
        openEdit(target);
        setReloadCount((n) => n + 1);
      } catch (e) {
        showFailure(e);
      }
    })();
    // 合図が来た時だけ動かす
  }, [jump]);

  // 追加した後、少し見せてから追加の欄へ戻る。その間に右側を触ったら戻らない（onPointerDownCapture・onKeyDownCapture）。
  // 別の欄へ移っていた時と、書き始めていた時も、戻らない
  useEffect(() => {
    if (!back) return;
    const timer = setTimeout(() => {
      setBack(null);
      if (viewSeq.current !== back.view || latest.current.dirty) return;
      if (back.kind === 'own') openNew();
      else openPanel({ mode: back.kind, item: null });
      setAdded(back.text);
    }, RETURN_MS);
    return () => clearTimeout(timer);
  }, [back]);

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
    viewSeq.current++;
    setErrors({});
    setActivityError(undefined);
    setBar(null);
    setDone(null);
    setBack(null);
    setAdded(null);
  }

  function openNew() {
    resetMessages();
    setPanelDirty(false);
    setSelection({ mode: 'new' });
    setActivityId('');
    setForm(emptyForm());
    setBase(emptyForm());
    dragged.current = false;
  }

  function openEdit(r: Reservation) {
    resetMessages();
    setSelection({ mode: 'edit', reservation: r });
    setActivityId(String(r.activityId));
    const f = formOf(r);
    setForm(f);
    setBase(f);
  }

  /** 活動を選んだら、日付と時刻を活動の値で最初に入れる（直せる。D-39） */
  function chooseActivity(id: string) {
    setActivityId(id);
    setActivityError(undefined);
    const a = (activities ?? []).find((x) => String(x.id) === id);
    if (a && !dragged.current) setForm((f) => ({ ...f, reservedOn: a.heldOn, startTime: hhmm(a.startTime), endTime: hhmm(a.endTime) }));
  }

  function showFailure(e: unknown, reloadable = true) {
    const stale = e instanceof ApiFailure && (e.kind === 'stale' || e.kind === 'notFound' || e.kind === 'rule');
    setBar({ message: messageOf(e), reload: reloadable && stale });
  }

  async function reloadNow() {
    setBar(null);
    setReloadCount((n) => n + 1);
    if (selection.mode === 'edit') {
      const view = viewSeq.current;
      try {
        const rs = await listActivityReservations(selection.reservation.activityId);
        if (viewSeq.current !== view) return;
        const fresh = rs.find((r) => r.id === selection.reservation.id);
        if (fresh) openEdit(fresh);
        else openNew();
      } catch (e) {
        if (viewSeq.current !== view) return; // 別の欄へ移っていたら、そこの内容を消さない
        openNew();
        showFailure(e, false);
      }
    }
  }

  /**
   * 返事の前に別の欄へ移っていた時: 画面は戻さず、一覧を読み直す。失敗は知らせる。
   * 同じ記録を開き直していた時だけ（書きかけが無ければ）、返ってきた内容に新しくする。
   */
  function repliedAway(error: unknown, change?: AwayChange, what = '予約') {
    setReloadCount((n) => n + 1);
    if (error) {
      setBar({ message: awayMessage(error, what), reload: false });
      return;
    }
    const { selection: now, dirty: writing } = latest.current;
    if (!change || writing) return;
    if (change.kind === 'own') {
      if (now.mode === 'edit' && now.reservation.id === change.saved.id) openEdit(change.saved);
    } else if (change.kind === 'other') {
      if (now.mode === 'other' && now.item?.id === change.id) {
        if (change.saved) openPanel({ mode: 'other', item: change.saved });
        else openNew();
      }
    } else if (now.mode === 'closed' && now.item?.id === change.id) {
      openNew();
    }
  }

  /** task の stayed() は、送った時と同じ欄を開いたままか */
  async function run(task: (stayed: () => boolean) => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setDone(null);
    setBar(null);
    const view = viewSeq.current;
    const what =
      selection.mode === 'edit'
        ? `${formatDay(selection.reservation.reservedOn)} ${selection.reservation.roomName} の予約`
        : `${formatDay(form.reservedOn)} の予約`;
    const stayed = () => viewSeq.current === view;
    try {
      await task(stayed);
    } catch (e) {
      if (!stayed()) {
        repliedAway(e, undefined, what);
      } else if (e instanceof ApiFailure && e.kind === 'validation') {
        const next: ReservationErrors = {};
        for (const k of ['roomId', 'reservedOn', 'startTime', 'endTime'] as const) {
          if (e.fieldErrors[k]) next[k] = e.fieldErrors[k];
        }
        if (e.fieldErrors.activityId) setActivityError(e.fieldErrors.activityId);
        if (Object.keys(next).length > 0 || e.fieldErrors.activityId) setErrors(next);
        else showFailure(e, false);
      } else {
        showFailure(e);
      }
    } finally {
      setBusy(false);
    }
  }

  function save() {
    if (dayLocked) return;
    const found = validateReservation(form);
    setErrors(found);
    const needActivity = selection.mode === 'new' && activityId === '';
    setActivityError(needActivity ? '活動を選んでください' : undefined);
    if (Object.keys(found).length > 0 || needActivity) return;
    void run(async (stayed) => {
      const saved =
        selection.mode === 'edit'
          ? await updateReservation(selection.reservation.id, selection.reservation.version, toInput(form))
          : await createReservation(Number(activityId), toInput(form));
      if (!stayed()) return repliedAway(null, { kind: 'own', saved });
      openEdit(saved);
      setDone('保存しました');
      if (selection.mode === 'new') {
        const text = `追加しました: ${formatDay(saved.reservedOn)} ${hhmm(saved.startTime)}〜${hhmm(saved.endTime)} ${saved.roomName}`;
        setBack({ view: viewSeq.current, kind: 'own', text });
      }
      if (monthOf(saved.reservedOn) !== monthRef.current) setMonth(monthOf(saved.reservedOn));
      else setReloadCount((n) => n + 1);
    });
  }

  function changeStatus(r: Reservation, to: ReservationStatus) {
    void (async () => {
      if (busy) return;
      // 確認は run の前に出す（やめても、今出ている知らせを消さない）。不可は経費と関係ないので、すぐ確認する
      if (to === 'REJECTED' && !window.confirm(statusChangeMessage(r, to))) return;
      const view = viewSeq.current;
      if (to === 'CANCELLED') {
        // 経費に入れてあるかは、開きっぱなしの古い画面の値でなく、今の値を読んで確かめる。
        // 読めなかった時は null（「確かめられなかった」と知らせる）
        const latest = await listActivityReservations(r.activityId).then(
          (all) => all.find((x) => x.id === r.id) ?? null,
          () => null,
        );
        // 読んでいる間に別の欄へ移ったら、やめる（移った先で、急に確認を出さない）
        if (viewSeq.current !== view) return;
        // 他で変えられた後（版が違う）なら、確認せずに送る。API が断り、読み直しの案内が出る
        if ((latest === null || latest.version === r.version) && !window.confirm(statusChangeMessage(latest, to))) return;
      }
      await run(async (stayed) => {
        const saved = await changeReservationStatus(r.id, r.version, to);
        if (!stayed()) return repliedAway(null, { kind: 'own', saved });
        openEdit(saved);
        setDone(`「${STATUS_LABEL[to]}」にしました`);
        setReloadCount((n) => n + 1);
      });
    })();
  }

  function openPanel(next: Selection) {
    resetMessages();
    setPanelDirty(false);
    setSelection(next);
  }

  /** 追加の欄の「リセット」: 消す前に確かめる（「追加する」の隣なので、押し間違いで消えないように。D-69） */
  function resetAdd() {
    if (!window.confirm('書いた内容を消して、最初の状態に戻します。よろしいですか？')) return;
    if (selection.mode === 'new') return openNew();
    openPanel(selection);
    setResetCount((n) => n + 1);
  }

  /** 左の一覧の行を選んだ */
  function selectEntry(e: Entry, confirmed = false) {
    // 開いている他団体・利用不可日の行を押し直しても、何もしない（書いた内容が残ったまま、未保存の扱いだけが消えた）
    if (e.kind !== 'own' && entryKey(e) === selectedKey) return setBack(null); // 読んでいるので、追加の欄へは戻さない
    if (!confirmed && !okToLeave()) return;
    if (e.kind === 'own') openEdit(e.item);
    else if (e.kind === 'other') openPanel({ mode: 'other', item: e.item });
    else openPanel({ mode: 'closed', item: e.item });
  }

  /** 追加する種類を切り替えた（自分たちの予約・他団体の予約・利用不可日） */
  function chooseKind(kind: Kind) {
    // 選択中のボタンをもう一度押しても、何もしない（開き直すと、書いた内容が消える）
    if (kind === addingKind) return;
    if (!okToLeave()) return;
    if (kind === 'own') openNew();
    else openPanel(kind === 'other' ? { mode: 'other', item: null } : { mode: 'closed', item: null });
  }

  /** 他団体・利用不可日の欄で、記録した・消した・読み直したい時。保存した物があればそれを選び、無ければ選びを外す */
  function panelChanged(saved: Entry | null) {
    setReloadCount((n) => n + 1);
    if (!saved) {
      openNew();
      return;
    }
    const day = saved.kind === 'closed' ? saved.item.closedOn : saved.kind === 'other' ? saved.item.reservedOn : '';
    if (day && monthOf(day) !== monthRef.current) setMonth(monthOf(day));
    // 追加の欄で保存した時だけ、少し見せてから追加の欄へ戻る
    const created = adding;
    openPanel(saved.kind === 'closed' ? { mode: 'closed', item: saved.item } : { mode: 'other', item: saved.kind === 'other' ? saved.item : null });
    if (!created || saved.kind === 'own') return;
    const text =
      saved.kind === 'closed'
        ? `追加しました: ${formatDay(day)} の利用不可日`
        : `追加しました: ${formatDay(day)} ${hhmm(saved.item.startTime)}〜${hhmm(saved.item.endTime)} ${saved.item.roomName}（他団体）`;
    setBack({ view: viewSeq.current, kind: saved.kind, text });
  }

  const entries = useMemo<Entry[] | null>(
    () =>
      list === null
        ? null
        : sortEntries([
            ...list.map((item): Entry => ({ kind: 'own', item })),
            ...others.map((item): Entry => ({ kind: 'other', item })),
            ...closedDays.map((item): Entry => ({ kind: 'closed', item })),
          ]),
    [list, others, closedDays],
  );
  const selectedKey: string | null =
    selection.mode === 'edit'
      ? entryKey({ kind: 'own', item: selection.reservation })
      : selection.mode === 'other' && selection.item
        ? entryKey({ kind: 'other', item: selection.item })
        : selection.mode === 'closed' && selection.item
          ? entryKey({ kind: 'closed', item: selection.item })
          : null;
  const adding = selection.mode === 'new' || (selection.mode === 'other' && !selection.item) || (selection.mode === 'closed' && !selection.item);
  const addingKind = selection.mode === 'new' ? 'own' : selection.mode === 'other' ? 'other' : 'closed';
  const current = selection.mode === 'edit' ? selection.reservation : null;
  const editable = selection.mode === 'new' || (current !== null && isActive(current.status));
  // 当日と過ぎた日には、自分たちの予約は取れない（D-72）。保存の前に、日付の欄で知らせる。
  // 当日になった予約の、時刻や部屋の直しはできる（日付を変えた時だけ確かめる）
  const dayLocked =
    editable && form.reservedOn !== '' && form.reservedOn <= today && (selection.mode === 'new' || form.reservedOn !== base.reservedOn);
  // 表の日が当日・過ぎた日の時は、自分たちの予約はなぞれない（他団体の予約の記録は、できる）
  const ownMode = selection.mode === 'new' || selection.mode === 'edit';
  const tableLocked = ownMode && tableDate !== '' && tableDate <= today;
  // 新しく登録する時: 選んだ活動に、有効な予約がもう一覧にあれば、先に気づかせる（間違える前に。D-41）
  const duplicate =
    selection.mode === 'new' && activityId !== ''
      ? (list ?? []).find((r) => String(r.activityId) === activityId && isActive(r.status))
      : undefined;

  // 保存する前の警告（R-5。禁止はしない）。予約や利用不可日が変わったら（reloadCount）、問い合わせ直す
  const check = useReservationCheck(editable, activityId, form, selection.mode === 'edit' ? selection.reservation.id : null, reloadCount);

  // 空きの表（R-8）の日付は、いま開いている予約・記録の日付に合わせて動く（自分で変えてもよい）
  const focusDay =
    selection.mode === 'new' || selection.mode === 'edit'
      ? form.reservedOn
      : selection.mode === 'other' && selection.item
        ? selection.item.reservedOn
        : selection.mode === 'closed' && selection.item
          ? selection.item.closedOn
          : '';
  // 開いているものの日付が変わった時だけ、表の日付を合わせる（描画の中で直す、React の勧める書き方）
  const [seenFocusDay, setSeenFocusDay] = useState(focusDay);
  if (focusDay !== seenFocusDay) {
    setSeenFocusDay(focusDay);
    if (focusDay) setTableDate(focusDay);
  }
  // 右で入れている時間の印（表と同じ日で、部屋と時刻が整っている時だけ）
  const marker =
    (selection.mode === 'new' || selection.mode === 'edit') &&
    form.reservedOn === tableDate &&
    Object.keys(validateReservation(form)).length === 0
      ? { roomId: Number(form.roomId), start: form.startTime, end: form.endTime }
      : null;

  /**
   * 表をなぞって時間を決めた（A5）: 入力欄に、部屋・日付・開始・終了を入れる。保存はボタン。
   * 予約を開いている時は、その予約は変えずに、新しい予約の追加へ切り替える（D-73）
   */
  function pickRange(roomId: number, start: string, end: string): boolean {
    if (selection.mode === 'other') {
      setOtherFill((f) => ({ roomId, reservedOn: tableDate, startTime: start, endTime: end, nonce: (f?.nonce ?? 0) + 1 }));
      return true;
    }
    if (selection.mode === 'edit') {
      if (!okToLeave()) return false;
      openNew();
    }
    dragged.current = true;
    setForm((f) => ({ ...f, roomId: String(roomId), reservedOn: tableDate, startTime: start, endTime: end }));
    setDone(null);
    return true;
  }

  /** 表の予約を押した: 左の一覧のその行を開く（D-51）。書きかけがあれば、確かめる */
  function pickFromTable(p: DayPick) {
    if (!okToLeave()) return;
    const day = p.kind === 'closed' ? p.item.closedOn : p.item.reservedOn;
    if (monthOf(day) !== monthRef.current) setMonth(monthOf(day));
    selectEntry(p, true);
  }

  return (
    <div className="cols">
      <section className="left" aria-label="予約の一覧">
        <div className="left-head">
          <span>
            <button type="button" className="btn quiet" aria-label="前の月" onClick={() => okToLeave() && (openNew(), setMonth(shiftMonth(month, -1)))}>
              ◀
            </button>{' '}
            {formatMonth(month)}{' '}
            <button type="button" className="btn quiet" aria-label="次の月" onClick={() => okToLeave() && (openNew(), setMonth(shiftMonth(month, 1)))}>
              ▶
            </button>
            <button type="button" className="btn now" disabled={month === monthOf(todayInTokyo())} onClick={() => okToLeave() && (openNew(), setMonth(monthOf(todayInTokyo())))}>
              今月
            </button>
          </span>
          {/* 追加の欄が出ている間は要らない。予約や記録を開いた時だけ、追加へ戻るボタンを出す */}
          {!adding && (
            <button type="button" className="btn main" disabled={busy} onClick={() => okToLeave() && openNew()}>
              ＋ 追加
            </button>
          )}
        </div>
        <ReservationList
          entries={entries}
          listError={listError}
          selectedKey={selectedKey}
          onSelect={selectEntry}
          onRetry={() => setReloadCount((n) => n + 1)}
        />
      </section>

      <section className="right" aria-label="予約の詳細" onPointerDownCapture={() => setBack(null)} onKeyDownCapture={() => setBack(null)}>
        {bar && (
          <FailureBar
            message={bar.reload && dirty ? `${bar.message}（読み直すと、この画面で書いた内容は消えます）` : bar.message}
            actionLabel={bar.reload ? '読み直す' : undefined}
            onAction={() => void reloadNow()}
            disabled={busy}
          />
        )}
        {/* 追加の時の見出しは、ここで「追加するもの」の上に出す（各欄は、記録を開いた時だけ自分の見出しを出す） */}
        {adding && (
          <>
            {/* 書きかけの知らせは見出しの横（下の欄との間を広げずに、知らせの上下を空ける。D-69） */}
            <div className="title-row">
              <h2 className="detail-title">{ADD_TITLE[addingKind]}</h2>
              {added && !dirty ? (
                <span className="ok" role="status">
                  {added}
                </span>
              ) : (
                <DirtyNote dirty={dirty} />
              )}
            </div>
            <fieldset className="kinds">
              <legend>追加するもの</legend>
              {(
                [
                  ['own', '自分たちの活動の予約'],
                  ['other', '他団体の予約'],
                  ['closed', '施設の利用不可日'],
                ] as const
              ).map(([kind, text]) => (
                <button
                  key={kind}
                  type="button"
                  className={`btn${addingKind === kind ? ' main' : ''}`}
                  aria-pressed={addingKind === kind}
                  disabled={busy}
                  onClick={() => chooseKind(kind)}
                >
                  {text}
                </button>
              ))}
            </fieldset>
          </>
        )}
        {selection.mode === 'other' && (
          <OtherPanel
            key={`other-${selection.item?.id ?? 'new'}-${selection.item?.version ?? 0}-${resetCount}`}
            onReset={resetAdd}
            rooms={rooms}
            item={selection.item}
            fill={otherFill}
            onDirtyChange={onPanelDirty}
            onBusyChange={setOtherBusy}
            onChanged={(saved) => panelChanged(saved ? { kind: 'other', item: saved } : null)}
            onAway={(error, change, what) => repliedAway(error, change && { kind: 'other', ...change }, what)}
          />
        )}
        {selection.mode === 'closed' && (
          <ClosedPanel
            key={`closed-${selection.item?.id ?? 'new'}-${resetCount}`}
            onReset={resetAdd}
            rooms={rooms}
            item={selection.item}
            onDirtyChange={onPanelDirty}
            onChanged={(saved) => panelChanged(saved ? { kind: 'closed', item: saved } : null)}
            onAway={(error, deletedId, what) => repliedAway(error, deletedId ? { kind: 'closed', id: deletedId } : undefined, what)}
          />
        )}
        {(selection.mode === 'new' || selection.mode === 'edit') && (
          <>
            {current && (
              <div className="title-row">
                <h2 className="detail-title">
                  {current.activityTitle}の予約
                  <span className={`status status-${current.status}`}>　{STATUS_LABEL[current.status]}</span>
                </h2>
                {editable && <DirtyNote dirty={dirty} />}
              </div>
            )}
            {current && !isActive(current.status) && (
              <div className="note">
                {STATUS_LABEL[current.status]}の予約は、直せません。同じ活動に、別の予約を作れます（{formatDay(current.reservedOn)}・{formatYen(current.fee)}）。
              </div>
            )}
            <ReservationForm
              form={form}
              errors={dayLocked ? { ...errors, reservedOn: '当日と過ぎた日は、予約できません。明日以降の日にしてください' } : errors}
              disabled={busy || !editable}
              rooms={rooms}
              activities={activities}
              activityId={activityId}
              onActivityChange={selection.mode === 'new' ? chooseActivity : null}
              activityError={activityError}
              onChange={(f) => {
                setForm(f);
                setDone(null);
              }}
            />
            {duplicate && (
              <div className="note warn" role="status">
                この活動には、有効な予約（{STATUS_LABEL[duplicate.status]}・{duplicate.roomName}）がもうあります。もう 1 つは作れません。
              </div>
            )}
            {editable && <WarningNote warnings={check.warnings} failed={check.failed} />}
            {editable && (
              <div className="actions">
                <button type="button" className={saveClass(dirty)} disabled={busy || !dirty || dayLocked || Boolean(duplicate) || isTaken(check.warnings)} onClick={save}>
                  {selection.mode === 'new' ? '追加する' : '保存'}
                </button>
                {busy && <span className="gray">送っています…</span>}
                {done && !busy && (
                  <span className="ok" role="status">
                    {done}
                  </span>
                )}
                {/* 「追加する」と押し間違えないように、右のはしに置く */}
                {selection.mode === 'new' && (
                  <button type="button" className="btn reset" disabled={busy || !dirty} onClick={resetAdd}>
                    リセット
                  </button>
                )}
              </div>
            )}
            {!editable && done && (
              <span className="ok" role="status">
                {done}
              </span>
            )}
            {current && current.status === 'CONFIRMED' && (
              <div className="box">
                <h3>経費</h3>
                <div className="actions">
                  <button type="button" className="btn" disabled={busy || dirty} onClick={() => onAddExpense(current)}>
                    経費に入れる
                  </button>
                </div>
                <p className="gray">
                  {dirty
                    ? '経費に入れる前に、書いた内容を保存するか、一覧から選び直してください。'
                    : `収支のタブで、利用日・施設利用料・${formatYen(current.fee)} が入った経費の登録が開きます。直してから保存できます。`}
                </p>
              </div>
            )}
            {current && nextStatuses(current.status).length > 0 && (
              <div className="box">
                <h3>状態: {STATUS_LABEL[current.status]}</h3>
                <div className="actions">
                  {nextStatuses(current.status).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`btn${s === 'REJECTED' || s === 'CANCELLED' ? ' danger' : ''}`}
                      disabled={busy || dirty}
                      onClick={() => changeStatus(current, s)}
                    >
                      {STATUS_ACTION[s]}
                    </button>
                  ))}
                </div>
                <p className="gray">
                  {dirty
                    ? '状態を変える前に、書いた内容を保存するか、一覧から選び直してください。'
                    : '不可・キャンセルにすると、元には戻せません。同じ活動に別の予約を作れます。'}
                </p>
              </div>
            )}
          </>
        )}
        <DayTable
          date={tableDate}
          onDateChange={setTableDate}
          reloadKey={reloadCount}
          onPick={pickFromTable}
          marker={marker}
          selectable={selection.mode === 'other' ? !otherBusy : ownMode && !busy && !tableLocked}
          sending={selection.mode === 'other' ? otherBusy : ownMode && busy}
          now={now}
          locked={tableLocked}
          startsNew={selection.mode === 'edit'}
          onSelect={pickRange}
        />
      </section>
    </div>
  );
}
