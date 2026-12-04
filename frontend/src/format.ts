// 金額を「1,234 円」の形にする。会費・経費・収支の画面で使う。
export function formatYen(amount: number): string {
  if (!Number.isInteger(amount)) {
    throw new Error(`金額は整数で渡してください: ${amount}`);
  }
  return `${amount.toLocaleString('ja-JP')} 円`;
}
