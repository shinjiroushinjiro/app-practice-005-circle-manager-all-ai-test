// 経費・初期残高の入力の決まり（要件定義書 2.10・D-54〜D-56）。サーバー（BalanceRequests.java・BalanceService.java）と同じ決まり・同じ文で断る。
import { isRealDate } from '../../format';

export const EXPENSE_MIN = 1;
export const EXPENSE_MAX = 1_000_000;
export const OPENING_MIN = 0;
export const OPENING_MAX = 10_000_000;
export const MEMO_MAX = 100;

/** 金額の欄（文字）を、全角の数字やカンマも許して数にする。数でなければ null */
function toInteger(text: string): number | null {
  const half = text
    .trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[,，]/g, '');
  return /^\d+$/.test(half) ? Number(half) : null;
}

/** 経費の金額（1〜1,000,000 円）。正しければ数、間違いなら理由の文 */
export function parseExpenseAmount(text: string): number | string {
  if (text.trim() === '') return '金額を入れてください';
  const n = toInteger(text);
  if (n === null) return '金額は円の整数で入れてください';
  if (n < EXPENSE_MIN || n > EXPENSE_MAX) return '金額は 1〜1,000,000 円です';
  return n;
}

/** 初期残高の金額（0〜10,000,000 円。マイナスは不可） */
export function parseOpeningAmount(text: string): number | string {
  if (text.trim() === '') return '金額を入れてください';
  const n = toInteger(text);
  if (n === null) return '初期残高は 0 以上の円の整数で入れてください';
  if (n < OPENING_MIN || n > OPENING_MAX) return '初期残高は 0〜10,000,000 円です';
  return n;
}

/** 経費の日付。openingStart は初期残高の月（2026-04。未登録なら null）。正しければ null */
export function validateSpentOn(value: string, openingStart: string | null): string | null {
  if (!value) return '日付を入れてください';
  if (!isRealDate(value)) return '日付が正しい日付ではありません';
  const year = Number(value.slice(0, 4));
  if (year < 2000 || year > 2100) return '日付は 2000〜2100 年にしてください';
  if (openingStart && value < `${openingStart}-01`) {
    return `初期残高の月（${Number(openingStart.slice(0, 4))}年${Number(openingStart.slice(5))}月）より前の日付は入れられません`;
  }
  return null;
}

export function validateMemo(memo: string): string | null {
  return memo.trim().length > MEMO_MAX ? `メモは ${MEMO_MAX} 文字までです` : null;
}

/** 使い始めの月（2026-04 の形）。正しければ null */
export function validateStartMonth(value: string): string | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return '使い始めた月を入れてください';
  const year = Number(value.slice(0, 4));
  if (year < 2000 || year > 2100) return '年は 2000〜2100 で指定してください';
  return null;
}
