// 会費の入力の決まり（要件定義書 2.10）。サーバー（FeeRequests.java・FeeService.java）と同じ決まり・同じ文で断る。
import { isRealDate } from '../../format';

export const FEE_MIN = 1;
export const FEE_MAX = 1_000_000;

/** 月会費の欄（文字）を確かめる。正しければ数、間違いなら理由の文 */
export function parseMonthlyFee(text: string): number | string {
  // 全角の数字やカンマも受け付ける（「３，０００」「3,000」）
  const half = text
    .trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[,，]/g, '');
  if (half === '') return '月会費を入れてください';
  if (!/^\d+$/.test(half)) return '月会費は円の整数で入れてください';
  const n = Number(half);
  if (n < FEE_MIN || n > FEE_MAX) return '月会費は 1〜1,000,000 円です';
  return n;
}

/** 受け取った日を確かめる。正しければ null */
export function validateReceivedOn(value: string, today: string): string | null {
  if (!value) return '受け取った日を入れてください';
  if (!isRealDate(value)) return '受け取った日が正しい日付ではありません';
  if (value > today) return '受け取った日に、先の日付は入れられません';
  if (value < '2000-01-01') return '受け取った日は 2000 年以降にしてください';
  return null;
}
