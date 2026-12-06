import { describe, expect, it } from 'vitest';
import type { Room } from '../../api/reservations';
import {
  emptyForm,
  entryKey,
  feeFor,
  isActive,
  nextStatuses,
  sortEntries,
  statusChangeMessage,
  validateReservation,
  type Entry,
} from './reservation';

const room: Room = { id: 1, name: '第 1 会議室', capacity: 10, feePer2h: 500 };

describe('feeFor（D-7）', () => {
  it('2 時間ごと、2 時間に満たない分は切り上げる', () => {
    expect(feeFor(room, '19:00', '21:00')).toBe(500);
    expect(feeFor(room, '19:00', '22:00')).toBe(1000); // 3 時間 → 4 時間分
    expect(feeFor(room, '19:00', '19:15')).toBe(500); // 15 分 → 2 時間分
    expect(feeFor(room, '10:00', '14:00')).toBe(1000);
    expect(feeFor(room, '10:00', '14:15')).toBe(1500);
  });

  it('部屋が無い・時刻が正しくない時は null', () => {
    expect(feeFor(undefined, '19:00', '21:00')).toBeNull();
    expect(feeFor(room, '19:10', '21:00')).toBeNull();
    expect(feeFor(room, '21:00', '19:00')).toBeNull();
    expect(feeFor(room, '', '21:00')).toBeNull();
  });
});

describe('validateReservation（D-39）', () => {
  const ok = { roomId: '1', reservedOn: '2026-12-08', startTime: '19:00', endTime: '21:00' };

  it('正しければ空', () => {
    expect(validateReservation(ok)).toEqual({});
  });

  it('必須の欠けを、欄ごとに出す', () => {
    const e = validateReservation(emptyForm());
    expect(e.roomId).toBe('部屋を選んでください');
    expect(e.reservedOn).toBe('日付を入れてください');
    expect(e.startTime).toBe('開始の時刻を入れてください');
    expect(e.endTime).toBe('終了の時刻を入れてください');
  });

  it('15 分ごと・終了は開始より後（サーバーと同じ文）', () => {
    expect(validateReservation({ ...ok, startTime: '19:10' }).startTime).toBe('時刻は 15 分ごとにしてください');
    expect(validateReservation({ ...ok, endTime: '21:10' }).endTime).toBe('時刻は 15 分ごとにしてください');
    expect(validateReservation({ ...ok, endTime: '19:00' }).endTime).toBe('終了は、開始より後にしてください');
    expect(validateReservation({ ...ok, endTime: '18:00' }).endTime).toBe('終了は、開始より後にしてください');
  });
});

describe('sortEntries（#72）', () => {
  const own = (id: number, on: string, start: string): Entry => ({
    kind: 'own',
    item: { id, roomId: 1, roomName: '第 1 会議室', activityId: 1, activityTitle: 'x', reservedOn: on, startTime: start, endTime: '23:00', status: 'PENDING', fee: 0, version: 0, expenseCount: 0, warnings: [] },
  });
  const other = (id: number, on: string, start: string): Entry => ({
    kind: 'other',
    item: { id, roomId: 1, roomName: '第 1 会議室', reservedOn: on, startTime: start, endTime: '23:00', label: null, version: 0 },
  });
  const closed = (id: number, on: string): Entry => ({
    kind: 'closed',
    item: { id, roomId: null, roomName: null, closedOn: on, reason: null, version: 0 },
  });

  it('日付 → 開始時刻の順。同じ日では、利用不可日が先頭', () => {
    const sorted = sortEntries([other(1, '2026-12-08', '09:00'), own(2, '2026-12-08', '19:00'), closed(3, '2026-12-08'), own(4, '2026-12-07', '20:00')]);
    expect(sorted.map(entryKey)).toEqual(['own-4', 'closed-3', 'other-1', 'own-2']);
  });

  it('同じ日・同じ時刻なら、利用不可・自分たち・他団体の順（API の時刻の形「00:00:00」でも）', () => {
    const sorted = sortEntries([other(1, '2026-12-08', '00:00:00'), own(2, '2026-12-08', '00:00:00'), closed(3, '2026-12-08')]);
    expect(sorted.map(entryKey)).toEqual(['closed-3', 'own-2', 'other-1']);
  });
});

describe('状態の決まり（D-40・D-41）', () => {
  it('変えられる状態', () => {
    expect(nextStatuses('PENDING')).toEqual(['CONFIRMED', 'REJECTED', 'CANCELLED']);
    expect(nextStatuses('CONFIRMED')).toEqual(['CANCELLED']);
    expect(nextStatuses('REJECTED')).toEqual([]);
    expect(nextStatuses('CANCELLED')).toEqual([]);
  });

  it('有効なのは申請中と確定だけ', () => {
    expect(isActive('PENDING')).toBe(true);
    expect(isActive('CONFIRMED')).toBe(true);
    expect(isActive('REJECTED')).toBe(false);
    expect(isActive('CANCELLED')).toBe(false);
  });
});

describe('statusChangeMessage（4.3・#90）', () => {
  it('経費が無ければ、経費のことは書かない', () => {
    expect(statusChangeMessage({ expenseCount: 0 }, 'CANCELLED')).not.toContain('経費');
  });
  it('経費があるキャンセルには、件数と「自動では消えない」を書く', () => {
    const m = statusChangeMessage({ expenseCount: 2 }, 'CANCELLED');
    expect(m).toContain('2 件');
    expect(m).toContain('自動では消えません');
  });
  it('経費の数を読めなかった時は、「確かめられなかった」と書く', () => {
    expect(statusChangeMessage(null, 'CANCELLED')).toContain('確かめられませんでした');
  });
  it('不可には、経費のことを書かない', () => {
    expect(statusChangeMessage({ expenseCount: 1 }, 'REJECTED')).not.toContain('経費');
  });
});
