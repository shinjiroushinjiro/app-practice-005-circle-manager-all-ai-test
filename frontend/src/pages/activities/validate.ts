// 活動の入力の決まり（要件定義書 2.10）。サーバー（ActivityRequests・ActivityService）と同じ決まり・同じ文で断る。
import type { ActivityInput } from '../../api/activities';
import { isRealDate } from '../../format';

export const TITLE_MAX = 100;
export const CONTENT_MAX = 2000;

export type ActivityFieldErrors = Partial<Record<keyof ActivityInput, string>>;

export function normalizeActivity(input: ActivityInput): ActivityInput {
  return { ...input, title: input.title.trim() };
}

function minutesOf(t: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(t.slice(0, 5));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

export function validateActivity(input: ActivityInput): ActivityFieldErrors {
  const errors: ActivityFieldErrors = {};
  if (!input.heldOn) errors.heldOn = '日付を入れてください';
  else if (!isRealDate(input.heldOn)) errors.heldOn = '日付が正しくありません';

  const start = input.startTime ? minutesOf(input.startTime) : null;
  const end = input.endTime ? minutesOf(input.endTime) : null;
  if (!input.startTime) errors.startTime = '開始の時刻を入れてください';
  else if (start === null || start % 15 !== 0) errors.startTime = '時刻は 15 分ごとにしてください';
  if (!input.endTime) errors.endTime = '終了の時刻を入れてください';
  else if (end === null || end % 15 !== 0) errors.endTime = '時刻は 15 分ごとにしてください';
  else if (start !== null && end <= start) errors.endTime = '終了は開始より後にしてください';

  const title = input.title.trim();
  if (title.length === 0) errors.title = '題名を入れてください';
  else if (title.length > TITLE_MAX) errors.title = '題名は 100 文字までです';
  if (input.content.length > CONTENT_MAX) errors.content = '内容は 2,000 文字までです';
  return errors;
}
