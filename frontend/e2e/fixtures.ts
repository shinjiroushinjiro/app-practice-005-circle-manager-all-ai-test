// すべての画面テストで使う土台。テストはここから test と expect を読み込む（@playwright/test から直接読み込まない）。#19
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';

const ALLOWED_HOST = '127.0.0.1';

export const test = base.extend({
  // 安全の決まり: テスト中のページは 127.0.0.1 以外につながせない（ユーザーと決めた。playwright.config.ts）
  context: async ({ context }, use) => {
    await context.route(
      (url) => url.hostname !== ALLOWED_HOST,
      (route) => route.abort('blockedbyclient'),
    );
    await use(context);
  },
});

export { expect };

/**
 * テスト専用の DB を空にする（どのテストも空から始める）。
 * この API は、API を e2e の設定で起動した時だけある（E2eResetController.java）。普段の API には無い。
 */
export async function resetDb(request: APIRequestContext) {
  const res = await request.post('/api/e2e/reset');
  expect(res.status()).toBe(204);
}

/** その宛先の返事を、release() を呼ぶまで止める（遅い返事の場面）。status を渡すと、失敗の返事にする */
export async function hold(page: Page, url: RegExp, method: string, status?: number) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let arrived = () => {};
  const sent = new Promise<void>((resolve) => (arrived = resolve));
  await page.route(url, async (route) => {
    if (route.request().method() !== method) return route.continue();
    arrived();
    await gate;
    return status ? route.fulfill({ status, body: '' }) : route.continue();
  });
  return { sent, release: () => release() };
}

/** 日本の「今日」から n 日後を 2026-12-09 の形で（マイナスなら前） */
export function dayFromToday(n: number): string {
  const tokyo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
  const [y, m, d] = tokyo.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** API でメンバーを作り、id を返す */
export async function addMemberByApi(request: APIRequestContext, name: string, joinedOn = dayFromToday(-30)) {
  const res = await request.post('/api/members', { data: { name, joinedOn } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

/**
 * 会場のタブで、予約の追加の欄を出す。何も開いていない時は最初から出ていて、ボタンが無い（D-67）。
 * 予約や記録を開いた後は、「＋ 追加」で戻る
 */
export async function showAddPanel(page: Page) {
  const button = page.getByRole('region', { name: '予約の一覧' }).getByRole('button', { name: '＋ 追加' });
  if ((await button.count()) > 0) await button.click();
}

/** API で活動を作り、id を返す */
export async function addActivityByApi(request: APIRequestContext, title: string, heldOn: string, startTime = '19:00') {
  const res = await request.post('/api/activities', {
    data: { heldOn, startTime, endTime: '21:00', category: 'READING', title, content: '' },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { activity: { id: number } }).activity.id;
}
