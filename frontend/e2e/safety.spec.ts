// 画面と API の守りのヘッダー（#36）を、本物の開発用サーバーと API で確かめる。
import { expect, test } from './fixtures';

test('画面は、ほかのサイトの枠の中に表示させない', async ({ request }) => {
  const res = await request.get('/');
  expect(res.status()).toBe(200);
  expect(res.headers()['x-frame-options']).toBe('DENY');
  expect(res.headers()['content-security-policy']).toBe("frame-ancestors 'none'");
});

test('画面を通した API の返事にも、守りのヘッダーが付く', async ({ request }) => {
  const res = await request.get('/api/members');
  expect(res.status()).toBe(200);
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
  expect(res.headers()['cache-control']).toBe('no-store');
});
