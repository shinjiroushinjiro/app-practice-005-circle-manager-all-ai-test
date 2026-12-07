// 月会費の API（backend の FeeController と同じ形）。#38
import { request } from './client';
import type { MemberStatus } from './members';

/** マス: 対象でない・出席（日が過ぎた）・欠席・参加予定（今日か先）・中止 */
export type FeeCell = 'NONE' | 'PRESENT' | 'ABSENT' | 'PLANNED' | 'CANCELLED';

/** 会費の状態: 払い済み・未払い（F-3・D-6）・まだ集める日が来ていない・集めない */
export type FeeStatus = 'PAID' | 'UNPAID' | 'NOT_YET' | 'NONE';

export type FeePayment = { id: number; receivedOn: string; amount: number };

export type FeeRow = {
  memberId: number;
  name: string;
  memberStatus: MemberStatus;
  cells: FeeCell[]; // activities と同じ並び
  fee: FeeStatus;
  payment: FeePayment | null;
};

export type FeeMonth = {
  month: string; // 2026-12 の形
  monthlyFee: number;
  feeVersion: number; // 月会費の設定の版。記録するときに送り、古い画面の金額のまま記録しないようにする
  asOf: string; // サーバーが数えた日（今日）
  activities: { id: number; heldOn: string; title: string; cancelled: boolean }[];
  rows: FeeRow[];
  unpaidCount: number;
  unpaidAmount: number; // 未払いの合計金額 = 未払いの人数 × 今の月会費（D-60）
};

export type FeeSettings = { monthlyFee: number; version: number };

const BASE = '/api/fees';

export function getFeeMonth(month: string): Promise<FeeMonth> {
  return request<FeeMonth>('GET', `${BASE}?month=${encodeURIComponent(month)}`);
}

/** 支払いの記録（F-1）。金額は送らない（サーバーが設定の月会費で決める） */
export function recordPayment(memberId: number, targetMonth: string, receivedOn: string, feeVersion: number): Promise<FeeMonth> {
  return request<FeeMonth>('POST', `${BASE}/payments`, { memberId, targetMonth, receivedOn, feeVersion });
}

/** 支払いの履歴の 1 行（F-5） */
export type MemberPayment = { id: number; targetMonth: string; receivedOn: string; amount: number };

export function listPayments(memberId: number): Promise<MemberPayment[]> {
  return request<MemberPayment[]>('GET', `${BASE}/payments?memberId=${memberId}`);
}

/** 支払いの取り消し（F-6。本当に消す）。人も送り、別の人の記録を消さないようにする */
export function deletePayment(id: number, memberId: number): Promise<void> {
  return request<void>('DELETE', `${BASE}/payments/${id}?memberId=${memberId}`);
}

export function updateFeeSettings(monthlyFee: number, version: number): Promise<FeeSettings> {
  return request<FeeSettings>('PUT', `${BASE}/settings`, { monthlyFee, version });
}
