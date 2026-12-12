// 「長く休んでいる」印（ピンク）を付けるかどうか（M-4・D-21、#32）。印だけで、状態は変えない。
import type { Member } from '../../api/members';

/** 週 1 回の活動なので、4 回続けて来ていない目安 */
export const LONG_ABSENCE_DAYS = 30;

/** 「2026-12-01」の 2 つの日付の差（日数。b − a） */
export function daysBetween(a: string, b: string): number {
  const toUtc = (v: string) => {
    const [y, m, d] = v.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** 在籍の人で、最後の出席（無ければ入会日）から 30 日以上たったら true */
export function isLongAbsent(member: Member, today: string): boolean {
  if (member.status !== 'ACTIVE') return false;
  return daysBetween(member.lastAttendedOn ?? member.joinedOn, today) >= LONG_ABSENCE_DAYS;
}
