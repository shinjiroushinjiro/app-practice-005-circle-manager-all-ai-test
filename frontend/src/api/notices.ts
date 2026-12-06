// 「気をつけること」の API（backend の NoticeController と同じ形）。#41
import { request } from './client';

/**
 * UNPAID_FEES（会費の未払い。month・count）と UPCOMING_PREP（近い活動の未完了の準備。activityId・heldOn・title・count。D-31）。
 * 使わない欄は null。段階 3 で予約を足す。知らない種類は画面に出さない
 */
export type Notice = {
  kind: 'UNPAID_FEES' | 'UPCOMING_PREP' | (string & {});
  month: string | null;
  count: number;
  activityId: number | null;
  heldOn: string | null;
  title: string | null;
};

export type Notices = { asOf: string; items: Notice[] };

export function getNotices(): Promise<Notices> {
  return request<Notices>('GET', '/api/notices');
}
