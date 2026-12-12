// 金額を「1,234 円」の形にする。会費・経費・収支の画面で使う。
export function formatYen(amount: number): string {
  if (!Number.isInteger(amount)) {
    throw new Error(`金額は整数で渡してください: ${amount}`);
  }
  return `${amount.toLocaleString('ja-JP')} 円`;
}

// 日本の「今日」を 2026-12-04 の形で返す（要件定義書 2.11: 今日は Asia/Tokyo で決める）。
export function todayInTokyo(now: Date = new Date()): string {
  // sv-SE（スウェーデン語）の書式は「2026-12-04」の形になる
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(now);
}

// 「2026-04-01」を「2026/04/01」の形で見せる。空なら「—」
export function formatDate(value: string | null): string {
  return value ? value.replaceAll('-', '/') : '—';
}

// 2026-02-30 のような、無い日付を見分ける
export function isRealDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** 「2026 年 12 月 13 日（日）」の形（空きの表の大きな日付） */
export function formatFullDay(value: string): string {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y} 年 ${m} 月 ${d} 日（${weekday}）`;
}

/** 日本の時刻を「14:05」の形で */
export function timeInTokyo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}

// 「2026-12-09」を「12/09(水)」の形で見せる
export function formatDay(value: string): string {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}(${weekday})`;
}

// 「2026-12-09」の n 日後（マイナスなら前）。日付が空・正しくなければそのまま返す
export function shiftDay(value: string, n: number): string {
  if (!isRealDate(value)) return value;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// 「2026-12-09」から「2026-12」（月）を取り出す
export const monthOf = (date: string): string => date.slice(0, 7);

// 「2026-12」の n か月後（マイナスなら前）
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

// 「2026-12」を「2026 年 12 月」の形で見せる
export function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${y} 年 ${m} 月`;
}
