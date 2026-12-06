// 活動メモの API（backend の ActivityNoteController と同じ形）。#58
import type { ActivityCategory } from './activities';
import { request } from './client';

export type ActivityNote = {
  activityId: number;
  content: string;
  goodPoints: string;
  improvements: string;
  handover: string;
  version: number;
};

/** 前回の申し送り（D-34）。申し送りの文と、元の活動の日付・題名 */
export type PreviousHandover = { activityId: number; heldOn: string; title: string; handover: string };

/** note はまだ書いていなければ null、previous は前回が無ければ null */
export type NoteView = { note: ActivityNote | null; previous: PreviousHandover | null };

export type NoteInput = { content: string; goodPoints: string; improvements: string; handover: string };

const url = (activityId: number) => `/api/activities/${activityId}/note`;

export function getNote(activityId: number): Promise<NoteView> {
  return request<NoteView>('GET', url(activityId));
}

/** version が null なら新しく書く。数字なら、その版を読んだ画面からの直し */
export function saveNote(activityId: number, input: NoteInput, version: number | null): Promise<NoteView> {
  return request<NoteView>('PUT', url(activityId), { ...input, version });
}

/** メモを探した 1 件（D-36・D-37）。field は一致した欄、snippet はその前後の文 */
export type NoteHit = {
  activityId: number;
  heldOn: string;
  title: string;
  category: ActivityCategory;
  field: 'content' | 'goodPoints' | 'improvements' | 'handover' | 'title';
  snippet: string;
};

export type NoteSearchResult = { hits: NoteHit[]; truncated: boolean };

/** 言葉は空でもよい。category が null なら種類は問わない */
export function searchNotes(q: string, category: ActivityCategory | null): Promise<NoteSearchResult> {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (category) params.set('category', category);
  const query = params.toString();
  return request<NoteSearchResult>('GET', `/api/notes/search${query ? `?${query}` : ''}`);
}

export function deleteNote(activityId: number, version: number): Promise<void> {
  return request<void>('DELETE', `${url(activityId)}?version=${version}`);
}
