// 会場予約の API（backend の ReservationController と同じ形）。#68
import { request } from './client';

export type ReservationStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED';

/** 部屋（R-1） */
export type Room = { id: number; name: string; capacity: number; feePer2h: number };

/** 予約の警告（R-5・R-7）。保存は止めない。type は決まった文字、message は画面に出す文 */
export type WarningType = 'CLOSED_DAY' | 'OTHER_OVERLAP' | 'OWN_OVERLAP' | 'TOO_SMALL' | 'SCHEDULE_MISMATCH';
export type Warning = { type: WarningType; message: string };

/** 自分たちの予約（R-2）。warnings は有効な予約（申請中・確定）だけに付く */
export type Reservation = {
  id: number;
  roomId: number;
  roomName: string;
  activityId: number;
  activityTitle: string;
  reservedOn: string;
  startTime: string;
  endTime: string;
  status: ReservationStatus;
  fee: number;
  version: number;
  /** この予約から「経費に入れた」経費の数（キャンセルの前に知らせる。4.3） */
  expenseCount: number;
  warnings: Warning[];
};

/** 日ごとの空きの表（R-8）。部屋ごとの、その日の有効な予約・他団体の予約・利用不可日 */
export type DayAvailability = {
  date: string;
  rooms: { room: Room; own: Reservation[]; other: OtherReservation[]; closed: ClosedDay[] }[];
};

export type ReservationInput = { roomId: number; reservedOn: string; startTime: string; endTime: string };

/** 他団体の予約の記録（R-3）。label は団体名やメモ */
export type OtherReservation = {
  id: number;
  roomId: number;
  roomName: string;
  reservedOn: string;
  startTime: string;
  endTime: string;
  label: string | null;
  version: number;
};

export type OtherInput = { roomId: number; reservedOn: string; startTime: string; endTime: string; label: string };

/** 施設の利用不可日（R-4）。roomId・roomName が null なら全部の部屋 */
export type ClosedDay = {
  id: number;
  roomId: number | null;
  roomName: string | null;
  closedOn: string;
  reason: string | null;
  version: number;
};

export type ClosedInput = { roomId: number | null; closedOn: string; reason: string };

export function listOtherReservations(month: string): Promise<OtherReservation[]> {
  return request<OtherReservation[]>('GET', `/api/other-reservations?month=${encodeURIComponent(month)}`);
}

export function createOtherReservation(input: OtherInput): Promise<OtherReservation> {
  return request<OtherReservation>('POST', '/api/other-reservations', input);
}

export function updateOtherReservation(id: number, version: number, input: OtherInput): Promise<OtherReservation> {
  return request<OtherReservation>('PUT', `/api/other-reservations/${id}`, { ...input, version });
}

export function deleteOtherReservation(id: number, version: number): Promise<void> {
  return request<void>('DELETE', `/api/other-reservations/${id}?version=${version}`);
}

export function listClosedDays(month: string): Promise<ClosedDay[]> {
  return request<ClosedDay[]>('GET', `/api/closed-days?month=${encodeURIComponent(month)}`);
}

export function createClosedDay(input: ClosedInput): Promise<ClosedDay> {
  return request<ClosedDay>('POST', '/api/closed-days', input);
}

export function deleteClosedDay(id: number, version: number): Promise<void> {
  return request<void>('DELETE', `/api/closed-days/${id}?version=${version}`);
}

export function getDayAvailability(date: string): Promise<DayAvailability> {
  return request<DayAvailability>('GET', `/api/venue/day?date=${encodeURIComponent(date)}`);
}

/** 保存する前に、同じ判定の警告だけを問い合わせる（何も保存しない）。excludeId は、直している予約の id */
export function checkReservation(
  activityId: number,
  input: ReservationInput,
  excludeId: number | null,
): Promise<Warning[]> {
  return request<Warning[]>('POST', '/api/reservations/check', { activityId, ...input, excludeId });
}

export function listRooms(): Promise<Room[]> {
  return request<Room[]>('GET', '/api/rooms');
}

export function listReservations(month: string): Promise<Reservation[]> {
  return request<Reservation[]>('GET', `/api/reservations?month=${encodeURIComponent(month)}`);
}

export function listActivityReservations(activityId: number): Promise<Reservation[]> {
  return request<Reservation[]>('GET', `/api/activities/${activityId}/reservations`);
}

export function createReservation(activityId: number, input: ReservationInput): Promise<Reservation> {
  return request<Reservation>('POST', '/api/reservations', { activityId, ...input });
}

export function updateReservation(id: number, version: number, input: ReservationInput): Promise<Reservation> {
  return request<Reservation>('PUT', `/api/reservations/${id}`, { ...input, version });
}

export function changeReservationStatus(id: number, version: number, status: ReservationStatus): Promise<Reservation> {
  return request<Reservation>('PUT', `/api/reservations/${id}/status`, { status, version });
}
