// メンバーの入力の決まり（要件定義書 2.10）。サーバー（MemberRequests.java）と同じ決まり・同じ文で断る。
import type { MemberInput } from '../../api/members';

export const NAME_MAX = 50;
export const MEMO_MAX = 2000;

export type MemberFieldErrors = Partial<Record<keyof MemberInput, string>>;

/** 送る前の形にそろえる（名前の前後の空白を除く） */
export function normalizeMember(input: MemberInput): MemberInput {
  return { name: input.name.trim(), joinedOn: input.joinedOn, memo: input.memo };
}

/** 2026-02-30 のような、無い日付も断る */
function isRealDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

export function validateMember(input: MemberInput): MemberFieldErrors {
  const errors: MemberFieldErrors = {};
  const name = input.name.trim();
  if (name.length === 0) errors.name = '名前を入れてください';
  else if (name.length > NAME_MAX) errors.name = '名前は 50 文字までです';
  if (!input.joinedOn) errors.joinedOn = '入会日を入れてください';
  else if (!isRealDate(input.joinedOn)) errors.joinedOn = '入会日が正しい日付ではありません';
  if (input.memo.length > MEMO_MAX) errors.memo = 'メモは 2,000 文字までです';
  return errors;
}
