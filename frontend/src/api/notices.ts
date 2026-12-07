// 「気をつけること」の API（backend の NoticeController と同じ形）。#41
import { request } from './client';

/**
 * UNPAID_FEES（会費の未払い。month・count）と UPCOMING_PREP（近い活動の未完了の準備。activityId・heldOn・title・count。D-31）。
 * PENDING_RESERVATIONS（申請中のままの予約。count = 申請中の数、activityId・title・heldOn = 一番早い予約の活動と日付。D-53）。
 * 使わない欄は null。知らない種類は画面に出さない
 */
export type Notice = {
  kind: 'UNPAID_FEES' | 'UPCOMING_PREP' | 'PENDING_RESERVATIONS' | (string & {});
  month: string | null;
  count: number;
  amount: number | null; // 会費の未払いの合計金額（円。D-60）。ほかの種類は null
  activityId: number | null;
  heldOn: string | null;
  title: string | null;
};

export type Notices = { asOf: string; items: Notice[] };

export function getNotices(): Promise<Notices> {
  return request<Notices>('GET', '/api/notices');
}
