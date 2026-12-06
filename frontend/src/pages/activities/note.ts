// 活動メモの入力の決まり（要件定義書 2.10・D-32）。サーバー（ActivityNoteRequests・ActivityNoteService）と同じ決まり・同じ文で断る。#58
import type { NoteInput } from '../../api/notes';

export const NOTE_MAX = 2000;

export const NOTE_LABEL: Record<keyof NoteInput, string> = {
  content: '当日の内容',
  goodPoints: '良かった点',
  improvements: '改善点',
  handover: '次回への申し送り',
};

export const NOTE_FIELDS = Object.keys(NOTE_LABEL) as (keyof NoteInput)[];

export type NoteErrors = Partial<Record<keyof NoteInput, string>>;

export const emptyNote = (): NoteInput => ({ content: '', goodPoints: '', improvements: '', handover: '' });

export function sameNote(a: NoteInput, b: NoteInput): boolean {
  return NOTE_FIELDS.every((k) => a[k] === b[k]);
}

/** 前後の空白（全角も）を除いた形。保存する形と、長さを数える形 */
export function normalizeNote(input: NoteInput): NoteInput {
  return {
    content: input.content.trim(),
    goodPoints: input.goodPoints.trim(),
    improvements: input.improvements.trim(),
    handover: input.handover.trim(),
  };
}

/** どれか 1 つは書く（D-32）。各欄 2,000 文字まで（空白を除いた後で数える）。問題が無ければ空の物 */
export function validateNote(input: NoteInput): NoteErrors {
  const n = normalizeNote(input);
  const errors: NoteErrors = {};
  for (const k of NOTE_FIELDS) {
    if (n[k].length > NOTE_MAX) errors[k] = `${NOTE_LABEL[k]}は 2,000 文字までです`;
  }
  if (NOTE_FIELDS.every((k) => n[k].length === 0)) {
    errors.content = 'どれか 1 つの欄に書いてください（メモを無くすなら「メモを消す」）';
  }
  return errors;
}
