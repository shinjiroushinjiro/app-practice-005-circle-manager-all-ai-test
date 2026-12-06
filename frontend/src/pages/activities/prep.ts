// 準備タスクの入力の決まり（要件定義書 2.10）と、左の一覧に出す「準備」の言葉（D-27）。#54
import type { Activity } from '../../api/activities';
import { isPast } from './isPast';

export const TASK_MAX = 100;

/** 内容の決まり。サーバー（PrepTaskRequests）と同じ決まり・同じ文で断る。問題が無ければ null */
export function validateTaskContent(content: string): string | null {
  const c = content.trim();
  if (c.length === 0) return '準備の内容を入れてください';
  if (c.length > TASK_MAX) return `準備の内容は ${TASK_MAX} 文字までです`;
  return null;
}

/**
 * 左の一覧に出す「準備」。今日か先の、中止でない活動で、タスクが 1 つ以上あるものだけ（D-27）。
 * 過ぎた活動・中止の活動には出さない（タスクは残る）。
 */
export function prepLabel(a: Activity): string | null {
  if (a.cancelled || isPast(a) || a.taskCount === 0) return null;
  return a.openTaskCount > 0 ? `準備 残り ${a.openTaskCount}` : '準備 済み';
}
