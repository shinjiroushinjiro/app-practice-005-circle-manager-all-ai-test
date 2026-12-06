// 会場予約の入力の決まり・料金・状態の決まり（要件定義書 2.7・D-7・D-39〜D-41）。サーバー（ReservationService）と同じ決まり・同じ文で断る。#68
import type { ClosedDay, OtherReservation, Reservation, ReservationInput, ReservationStatus, Room } from '../../api/reservations';

/** 会場タブの一覧の 1 行。自分たちの予約・他団体の予約・施設の利用不可日（#72） */
export type Entry =
  | { kind: 'own'; item: Reservation }
  | { kind: 'other'; item: OtherReservation }
  | { kind: 'closed'; item: ClosedDay };

export const entryKey = (e: Entry): string => `${e.kind}-${e.item.id}`;

const dayOf = (e: Entry): string => (e.kind === 'closed' ? e.item.closedOn : e.item.reservedOn);
// 利用不可日は終日。その日の先頭に出す
// API の時刻は「19:00:00」の形。比べる前に「19:00」にそろえる
const timeOf = (e: Entry): string => (e.kind === 'closed' ? '00:00' : e.item.startTime.slice(0, 5));
const KIND_ORDER = { closed: 0, own: 1, other: 2 } as const;

/** 日付 → 開始時刻 → 利用不可・自分たち・他団体 → id の順に並べる */
export function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort(
    (a, b) =>
      dayOf(a).localeCompare(dayOf(b)) ||
      timeOf(a).localeCompare(timeOf(b)) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.item.id - b.item.id,
  );
}

export const STATUS_LABEL: Record<ReservationStatus, string> = {
  PENDING: '申請中',
  CONFIRMED: '確定',
  REJECTED: '不可',
  CANCELLED: 'キャンセル',
};

/** 不可・キャンセルにする前の確認の文。経費に入れてあれば、経費は自動では消えないと知らせる（4.3・#90） */
export function statusChangeMessage(r: Pick<Reservation, 'expenseCount'> | null, to: ReservationStatus): string {
  const base = `予約を「${STATUS_LABEL[to]}」にします。元の状態には戻せません。`;
  if (to !== 'CANCELLED') return base;
  // r が null = 今の経費の数を読めなかった。無いように見せず、「確かめられなかった」と知らせる（D-52 と同じ考え方）
  if (r === null) return `${base}\n\n経費に入れてあるか確かめられませんでした。入れてあれば、経費は自動では消えません。収支のタブで確かめてください。`;
  if (r.expenseCount === 0) return base;
  return `${base}\n\nこの予約から入れた経費が ${r.expenseCount} 件あります。経費は自動では消えません。収支のタブで、要らなければ消し、キャンセル料がかかれば足してください。`;
}

/** 有効な予約（D-41）。1 つの活動に 1 つまで */
export const isActive = (s: ReservationStatus): boolean => s === 'PENDING' || s === 'CONFIRMED';

/** 今の状態から変えられる状態（D-40）。不可・キャンセルからは戻せない */
export function nextStatuses(s: ReservationStatus): ReservationStatus[] {
  if (s === 'PENDING') return ['CONFIRMED', 'REJECTED', 'CANCELLED'];
  if (s === 'CONFIRMED') return ['CANCELLED'];
  return [];
}

/** 状態ボタンの文字 */
export const STATUS_ACTION: Record<ReservationStatus, string> = {
  PENDING: '申請中に戻す',
  CONFIRMED: '確定にする',
  REJECTED: '不可にする',
  CANCELLED: 'キャンセルにする',
};

export type ReservationForm = { roomId: string; reservedOn: string; startTime: string; endTime: string };
export type ReservationErrors = Partial<Record<keyof ReservationForm, string>>;

export const emptyForm = (): ReservationForm => ({ roomId: '', reservedOn: '', startTime: '', endTime: '' });

export const sameForm = (a: ReservationForm, b: ReservationForm): boolean =>
  a.roomId === b.roomId && a.reservedOn === b.reservedOn && a.startTime === b.startTime && a.endTime === b.endTime;

const toMinutes = (t: string): number => {
  const [h, m] = t.split(':');
  return Number(h) * 60 + Number(m);
};

const onQuarter = (t: string): boolean => /^\d{2}:\d{2}(:00)?$/.test(t) && toMinutes(t) % 15 === 0;

/** 料金（D-7）。2 時間ごと、2 時間に満たない分は 2 時間に切り上げる。時刻が正しくなければ null */
export function feeFor(room: Room | undefined, start: string, end: string): number | null {
  if (!room || !onQuarter(start) || !onQuarter(end)) return null;
  const minutes = toMinutes(end) - toMinutes(start);
  if (minutes <= 0) return null;
  return Math.ceil(minutes / 120) * room.feePer2h;
}

/** 送る前の確かめ（D-39）。問題が無ければ空の物 */
export function validateReservation(form: ReservationForm): ReservationErrors {
  const errors: ReservationErrors = {};
  if (!form.roomId) errors.roomId = '部屋を選んでください';
  if (!form.reservedOn) errors.reservedOn = '日付を入れてください';
  if (!form.startTime) errors.startTime = '開始の時刻を入れてください';
  else if (!onQuarter(form.startTime)) errors.startTime = '時刻は 15 分ごとにしてください';
  if (!form.endTime) errors.endTime = '終了の時刻を入れてください';
  else if (!onQuarter(form.endTime)) errors.endTime = '時刻は 15 分ごとにしてください';
  else if (form.startTime && onQuarter(form.startTime) && toMinutes(form.endTime) <= toMinutes(form.startTime)) {
    errors.endTime = '終了は、開始より後にしてください';
  }
  return errors;
}

export function toInput(form: ReservationForm): ReservationInput {
  return { roomId: Number(form.roomId), reservedOn: form.reservedOn, startTime: form.startTime, endTime: form.endTime };
}
