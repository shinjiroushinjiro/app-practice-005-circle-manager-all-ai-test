// すべての画面テストで使う土台。テストはここから test と expect を読み込む（@playwright/test から直接読み込まない）。#19
import { test as base, expect, type APIRequestContext } from '@playwright/test';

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

/** テスト専用の DB のメンバーを全員消す（どのテストも 0 人から始める） */
export async function clearMembers(request: APIRequestContext) {
  const res = await request.get('/api/members');
  expect(res.ok()).toBeTruthy();
  const members = (await res.json()) as { id: number; version: number }[];
  for (const m of members) {
    const del = await request.delete(`/api/members/${m.id}?version=${m.version}`);
    expect(del.status()).toBe(204);
  }
}
