import { describe, expect, it } from 'vitest';
import type { Room } from '../../api/reservations';
import { emptyForm, feeFor, isActive, nextStatuses, validateReservation } from './reservation';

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
