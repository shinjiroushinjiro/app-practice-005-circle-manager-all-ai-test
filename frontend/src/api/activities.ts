// 活動と出欠の API（backend の ActivityController と同じ形）。#30
import { request } from './client';
import type { MemberStatus } from './members';

export type ActivityCategory = 'PROGRAMMING' | 'READING' | 'ENGLISH' | 'OTHER';

export const CATEGORY_LABEL: Record<ActivityCategory, string> = {
  PROGRAMMING: 'プログラミング勉強会',
  READING: '読書会',
  ENGLISH: '英会話',
  OTHER: 'その他',
};

export type Activity = {
  id: number;
  heldOn: string; // 2026-12-09
  startTime: string; // 19:00（秒が付くこともある）
  endTime: string;
  category: ActivityCategory;
  title: string;
  content: string;
  cancelled: boolean;
  version: number;
  targetCount: number; // 対象者
  absentCount: number; // 欠席
  attendingCount: number; // 出席予定（対象者 − 欠席）
  taskCount: number; // 準備タスクの数
  openTaskCount: number; // そのうち未完了
};

export type Attendance = { memberId: number; name: string; memberStatus: MemberStatus; absent: boolean };

export type ActivityDetail = { activity: Activity; attendances: Attendance[] };

export type ActivityInput = {
  heldOn: string;
  startTime: string;
  endTime: string;
  category: ActivityCategory;
  title: string;
  content: string;
};

const BASE = '/api/activities';

/** 時刻を「19:00」の形にそろえる（API は秒を付けて返すことがある） */
export const hhmm = (t: string): string => t.slice(0, 5);

export function listActivities(month: string): Promise<Activity[]> {
  return request<Activity[]>('GET', `${BASE}?month=${encodeURIComponent(month)}`);
}

/** 次の活動（今日を含み、中止を飛ばす）。無ければ undefined */
export function nextActivity(): Promise<Activity | undefined> {
  return request<Activity | undefined>('GET', `${BASE}/next`);
}

export function getActivity(id: number): Promise<ActivityDetail> {
  return request<ActivityDetail>('GET', `${BASE}/${id}`);
}

export function createActivity(input: ActivityInput): Promise<ActivityDetail> {
  return request<ActivityDetail>('POST', BASE, input);
}

export function updateActivity(id: number, version: number, input: ActivityInput): Promise<ActivityDetail> {
  return request<ActivityDetail>('PUT', `${BASE}/${id}`, { ...input, version });
}

export function changeCancelled(id: number, version: number, cancelled: boolean): Promise<ActivityDetail> {
  return request<ActivityDetail>('PUT', `${BASE}/${id}/cancelled`, { cancelled, version });
}

export function changeAbsent(id: number, memberId: number, absent: boolean): Promise<ActivityDetail> {
  return request<ActivityDetail>('PUT', `${BASE}/${id}/attendances/${memberId}`, { absent });
}

export function deleteActivity(id: number, version: number): Promise<void> {
  return request<void>('DELETE', `${BASE}/${id}?version=${version}`);
}
