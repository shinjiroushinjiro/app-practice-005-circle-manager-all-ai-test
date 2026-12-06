// 会場のタブ（要件定義書 2.7 の R-1・R-2・R-6、D-39〜D-41。案 A: 左に月の予約の一覧、右にフォーム）。#68
// 他団体の予約・利用不可日（R-3・R-4）と、警告・ずれ・空きの表（R-5・R-7・R-8）は、次の PR で足す。
import { useEffect, useRef, useState } from 'react';
import { getActivity, hhmm, listActivities, type Activity } from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import {
  changeReservationStatus,
  createReservation,
  listActivityReservations,
  listReservations,
  listRooms,
  updateReservation,
  type Reservation,
  type ReservationStatus,
  type Room,
} from '../../api/reservations';
import { FailureBar } from '../../components/FailureBar';
import { formatDay, formatMonth, formatYen, monthOf, shiftMonth, todayInTokyo } from '../../format';
import { ReservationForm } from './ReservationForm';
import { ReservationList } from './ReservationList';
import {
  STATUS_ACTION,
  STATUS_LABEL,
  emptyForm,
  isActive,
  nextStatuses,
  sameForm,
  toInput,
  validateReservation,
  type ReservationErrors,
  type ReservationForm as Form,
} from './reservation';

type Selection = { mode: 'none' } | { mode: 'new' } | { mode: 'edit'; reservation: Reservation };
type Bar = { message: string; reload: boolean };

type Props = {
  active: boolean;
  /** 活動の詳細の「会場の箱」から来た合図（n は同じ活動をもう一度押した時も動くため） */
  jump: { activityId: number; n: number } | null;
};

const messageOf = (e: unknown): string => (e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);

const formOf = (r: Reservation): Form => ({
  roomId: String(r.roomId),
  reservedOn: r.reservedOn,
  startTime: hhmm(r.startTime),
  endTime: hhmm(r.endTime),
});

export function VenuePage({ active, jump }: Props) {
  const [month, setMonth] = useState(() => monthOf(todayInTokyo()));
  const [rooms, setRooms] = useState<Room[]>([]);
  const [list, setList] = useState<Reservation[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [activities, setActivities] = useState<Activity[] | null>(null);
  const [selection, setSelection] = useState<Selection>({ mode: 'none' });
  const [activityId, setActivityId] = useState('');
  const [form, setForm] = useState<Form>(emptyForm);
  const [base, setBase] = useState<Form>(emptyForm);
  const [errors, setErrors] = useState<ReservationErrors>({});
  const [activityError, setActivityError] = useState<string | undefined>(undefined);
  const [bar, setBar] = useState<Bar | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  const listSeq = useRef(0);
  const monthRef = useRef(month);
  monthRef.current = month;

  const dirty = selection.mode === 'new' ? activityId !== '' || !sameForm(form, base) : selection.mode === 'edit' && !sameForm(form, base);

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
    listReservations(month).then(
      (data) => {
        if (mine === listSeq.current) setList(data);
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
    void (async () => {
      try {
        const rs = await listActivityReservations(jump.activityId);
        const target = rs.find((r) => isActive(r.status)) ?? rs[rs.length - 1];
        if (!target) {
          // 予約がまだ無い活動: その活動を選んだ「予約を追加」を開く（日付と時刻は活動の値）
          const { activity } = await getActivity(jump.activityId);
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
    setErrors({});
    setActivityError(undefined);
    setBar(null);
    setDone(null);
  }

  function openNew() {
    resetMessages();
    setSelection({ mode: 'new' });
    setActivityId('');
    setForm(emptyForm());
    setBase(emptyForm());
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
    if (a) setForm((f) => ({ ...f, reservedOn: a.heldOn, startTime: hhmm(a.startTime), endTime: hhmm(a.endTime) }));
  }

  function showFailure(e: unknown, reloadable = true) {
    const stale = e instanceof ApiFailure && (e.kind === 'stale' || e.kind === 'notFound' || e.kind === 'rule');
    setBar({ message: messageOf(e), reload: reloadable && stale });
  }

  async function reloadNow() {
    setBar(null);
    setReloadCount((n) => n + 1);
    if (selection.mode === 'edit') {
      try {
        const rs = await listActivityReservations(selection.reservation.activityId);
        const fresh = rs.find((r) => r.id === selection.reservation.id);
        if (fresh) openEdit(fresh);
        else setSelection({ mode: 'none' });
      } catch (e) {
        setSelection({ mode: 'none' });
        showFailure(e, false);
      }
    }
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setDone(null);
    setBar(null);
    try {
      await task();
    } catch (e) {
      if (e instanceof ApiFailure && e.kind === 'validation') {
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
    const found = validateReservation(form);
    setErrors(found);
    const needActivity = selection.mode === 'new' && activityId === '';
    setActivityError(needActivity ? '活動を選んでください' : undefined);
    if (Object.keys(found).length > 0 || needActivity) return;
    void run(async () => {
      const saved =
        selection.mode === 'edit'
          ? await updateReservation(selection.reservation.id, selection.reservation.version, toInput(form))
          : await createReservation(Number(activityId), toInput(form));
      openEdit(saved);
      setDone('保存しました');
      if (monthOf(saved.reservedOn) !== monthRef.current) setMonth(monthOf(saved.reservedOn));
      else setReloadCount((n) => n + 1);
    });
  }

  function changeStatus(r: Reservation, to: ReservationStatus) {
    if (
      (to === 'REJECTED' || to === 'CANCELLED') &&
      !window.confirm(`予約を「${STATUS_LABEL[to]}」にします。元の状態には戻せません。`)
    ) {
      return;
    }
    void run(async () => {
      const saved = await changeReservationStatus(r.id, r.version, to);
      openEdit(saved);
      setDone(`「${STATUS_LABEL[to]}」にしました`);
      setReloadCount((n) => n + 1);
    });
  }

  const selectedId = selection.mode === 'edit' ? selection.reservation.id : null;
  const current = selection.mode === 'edit' ? selection.reservation : null;
  const editable = selection.mode === 'new' || (current !== null && isActive(current.status));
  // 新しく登録する時: 選んだ活動に、有効な予約がもう一覧にあれば、先に気づかせる（間違える前に。D-41）
  const duplicate =
    selection.mode === 'new' && activityId !== ''
      ? (list ?? []).find((r) => String(r.activityId) === activityId && isActive(r.status))
      : undefined;

  return (
    <div className="cols">
      <section className="left" aria-label="予約の一覧">
        <div className="left-head">
          <span>
            <button type="button" className="btn quiet" aria-label="前の月" onClick={() => okToLeave() && (setSelection({ mode: 'none' }), setMonth(shiftMonth(month, -1)))}>
              ◀
            </button>{' '}
            {formatMonth(month)}{' '}
            <button type="button" className="btn quiet" aria-label="次の月" onClick={() => okToLeave() && (setSelection({ mode: 'none' }), setMonth(shiftMonth(month, 1)))}>
              ▶
            </button>
          </span>
          <button type="button" className="btn main" disabled={busy} onClick={() => okToLeave() && openNew()}>
            ＋ 予約を追加
          </button>
        </div>
        <ReservationList
          list={list}
          listError={listError}
          selectedId={selectedId}
          onSelect={(r) => okToLeave() && openEdit(r)}
          onRetry={() => setReloadCount((n) => n + 1)}
        />
      </section>

      <section className="right" aria-label="予約の詳細">
        {bar && (
          <FailureBar
            message={bar.reload && dirty ? `${bar.message}（読み直すと、この画面で書いた内容は消えます）` : bar.message}
            actionLabel={bar.reload ? '読み直す' : undefined}
            onAction={() => void reloadNow()}
            disabled={busy}
          />
        )}
        {selection.mode === 'none' && (
          <p className="gray center">
            左の一覧から予約を選ぶか、「＋ 予約を追加」を押してください。
            <br />
            <button type="button" className="btn main" onClick={openNew}>
              ＋ 予約を追加
            </button>
          </p>
        )}
        {selection.mode !== 'none' && (
          <>
            <h2 className="detail-title">
              {selection.mode === 'new' ? '予約を追加' : `${current?.activityTitle}の予約`}
              {current && (
                <span className={`status status-${current.status}`}>　{STATUS_LABEL[current.status]}</span>
              )}
            </h2>
            {current && !isActive(current.status) && (
              <div className="note">
                {STATUS_LABEL[current.status]}の予約は、直せません。同じ活動に、別の予約を作れます（{formatDay(current.reservedOn)}・{formatYen(current.fee)}）。
              </div>
            )}
            <ReservationForm
              form={form}
              errors={errors}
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
            {editable && (
              <div className="actions">
                <button type="button" className="btn main" disabled={busy || !dirty || Boolean(duplicate)} onClick={save}>
                  {selection.mode === 'new' ? '追加する' : '保存'}
                </button>
                {dirty && !busy && <span className="yellow">保存していない変更があります</span>}
                {busy && <span className="gray">送っています…</span>}
                {done && !busy && (
                  <span className="ok" role="status">
                    {done}
                  </span>
                )}
              </div>
            )}
            {!editable && done && (
              <span className="ok" role="status">
                {done}
              </span>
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
      </section>
    </div>
  );
}
