// 「長く休んでいる」印の境目（D-21）。
import { describe, expect, it } from 'vitest';
import type { Member } from '../../api/members';
import { daysBetween, isLongAbsent } from './longAbsence';

const base: Member = {
  id: 1,
  name: '架空 一郎',
  joinedOn: '2026-01-10',
  status: 'ACTIVE',
  memo: '',
  version: 0,
  lastAttendedOn: '2026-11-05',
};

describe('daysBetween', () => {
  it('月や年をまたいでも日数で数える', () => {
    expect(daysBetween('2026-11-30', '2026-12-01')).toBe(1);
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
    expect(daysBetween('2026-12-05', '2026-12-01')).toBe(-4);
  });
});

describe('isLongAbsent', () => {
  it('最後の出席から 30 日で印が付き、29 日では付かない', () => {
    expect(isLongAbsent(base, '2026-12-04')).toBe(false); // 29 日
    expect(isLongAbsent(base, '2026-12-05')).toBe(true); // 30 日
  });

  it('まだ出席していなければ入会日から数える', () => {
    const m = { ...base, lastAttendedOn: null, joinedOn: '2026-11-20' };
    expect(isLongAbsent(m, '2026-12-05')).toBe(false);
    expect(isLongAbsent(m, '2026-12-20')).toBe(true);
  });

  it('入会日が先の日付でも印は付かない', () => {
    expect(isLongAbsent({ ...base, lastAttendedOn: null, joinedOn: '2027-01-01' }, '2026-12-05')).toBe(false);
  });

  it('休止・退会の人には付けない', () => {
    expect(isLongAbsent({ ...base, status: 'PAUSED' }, '2027-06-01')).toBe(false);
    expect(isLongAbsent({ ...base, status: 'LEFT' }, '2027-06-01')).toBe(false);
  });
});
