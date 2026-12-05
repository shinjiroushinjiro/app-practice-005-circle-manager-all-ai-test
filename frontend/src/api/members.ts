// メンバーの API（backend の MemberController と同じ形）。#19
import { request } from './client';

export type MemberStatus = 'ACTIVE' | 'PAUSED' | 'LEFT';

export const STATUS_LABEL: Record<MemberStatus, string> = {
  ACTIVE: '在籍',
  PAUSED: '休止',
  LEFT: '退会',
};

export type Member = {
  id: number;
  name: string;
  joinedOn: string; // 2026-04-01 の形
  status: MemberStatus;
  memo: string;
  version: number;
  lastAttendedOn: string | null; // 最後に出席した日（M-4・D-19）。まだ出席していなければ null
};

/** 1 年分の参加状況（A-8・D-19・D-20）。months は 1〜12 月の 12 件 */
export type Participation = {
  memberId: number;
  year: number;
  months: { month: number; attended: number; target: number }[];
  attended: number;
  target: number;
  lastAttendedOn: string | null; // 表と同じ時に読んだ最後の出席（M-4）
  asOf: string; // サーバーが数えた日（今日）。「長く休んでいる」印もこの日で決める
};

export type MemberInput = { name: string; joinedOn: string; memo: string };

const BASE = '/api/members';

export function listMembers(includeLeft: boolean): Promise<Member[]> {
  const query = includeLeft ? '' : '?status=ACTIVE&status=PAUSED';
  return request<Member[]>('GET', BASE + query);
}

export function getMember(id: number): Promise<Member> {
  return request<Member>('GET', `${BASE}/${id}`);
}

export function getParticipation(id: number, year: number): Promise<Participation> {
  return request<Participation>('GET', `${BASE}/${id}/participation?year=${year}`);
}

export function createMember(input: MemberInput): Promise<Member> {
  return request<Member>('POST', BASE, input);
}

export function updateMember(id: number, version: number, input: MemberInput): Promise<Member> {
  return request<Member>('PUT', `${BASE}/${id}`, { ...input, version });
}

export function changeMemberStatus(id: number, version: number, status: MemberStatus): Promise<Member> {
  return request<Member>('PUT', `${BASE}/${id}/status`, { status, version });
}

export function deleteMember(id: number, version: number): Promise<void> {
  return request<void>('DELETE', `${BASE}/${id}?version=${version}`);
}
