// 「気をつけること」の API（backend の NoticeController と同じ形）。#41
import { request } from './client';

/** 今は UNPAID_FEES（会費の未払い）だけ。段階 2・3 で準備タスクと予約を足す */
export type Notice = { kind: 'UNPAID_FEES'; month: string; count: number };

export type Notices = { asOf: string; items: Notice[] };

export function getNotices(): Promise<Notices> {
  return request<Notices>('GET', '/api/notices');
}
