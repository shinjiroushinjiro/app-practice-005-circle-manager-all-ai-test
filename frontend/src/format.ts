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
