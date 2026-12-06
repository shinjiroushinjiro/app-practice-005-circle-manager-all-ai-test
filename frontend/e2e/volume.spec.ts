// データが多い時の速さ（要件定義書 2.11: メンバー 100 名・活動 10 年分でも、どの画面も 1 秒以内に出る）を測る。
// 準備に時間がかかるので、普段は動かさない。測る時だけ `VOLUME=1 npm run e2e -- e2e/volume.spec.ts` で動かす（最終チェック #93）。
import type { APIRequestContext } from '@playwright/test';
import { addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';

const MEMBERS = 100;
const ACTIVITIES = 520; // 10 年分（週に 1 回）
const LIMIT_MS = 1000;

test.skip(!process.env.VOLUME, '測る時だけ動かす（VOLUME=1）');
test.setTimeout(600_000);

async function post(request: APIRequestContext, url: string, data: unknown) {
  const res = await request.post(url, { data });
  expect(res.status(), url).toBeLessThan(300);
  return res;
}

async function timed(request: APIRequestContext, url: string) {
  const start = Date.now();
  const res = await request.get(url);
  const ms = Date.now() - start;
  expect([200, 204], url).toContain(res.status()); // 204 = 該当なし（次の活動が無い時）
  return ms;
}

test('メンバー 100 名・活動 520 件（10 年分）でも、API も画面も 1 秒以内', async ({ page, request }) => {
  await resetDb(request);
  const joined = dayFromToday(-3700);
  const ids: number[] = [];
  for (let i = 0; i < MEMBERS; i++) ids.push(await addMemberByApi(request, `架空 量${i}`, joined));

  const activityIds: number[] = [];
  for (let k = 1; k <= ACTIVITIES; k++) {
    const res = await post(request, '/api/activities', {
      heldOn: dayFromToday(-7 * k + 3), startTime: '19:00', endTime: '21:00', category: 'READING', title: `架空の会 ${k}`, content: '',
    });
    activityIds.push(((await res.json()) as { activity: { id: number } }).activity.id);
  }
  for (const k of [2, 9]) {
    await post(request, '/api/activities', {
      heldOn: dayFromToday(k), startTime: '19:00', endTime: '21:00', category: 'READING', title: `架空の次の会 ${k}`, content: '',
    });
  }
  // 今月の会費・経費・メモ・予約・初期残高も、それなりに入れる
  const month = dayFromToday(0).slice(0, 7);
  for (const id of ids) await post(request, '/api/fees/payments', { memberId: id, targetMonth: month, receivedOn: dayFromToday(0), feeVersion: 0 });
  await post(request, '/api/opening-balance', { startMonth: dayFromToday(-3650).slice(0, 7), amount: 100000 });
  for (let k = 0; k < 120; k++) {
    await post(request, '/api/expenses', { spentOn: dayFromToday(-30 * k), category: 'OTHER', amount: 1000, memo: '' });
  }
  for (const id of activityIds.slice(0, 200)) {
    await request.put(`/api/activities/${id}/note`, { data: { content: '架空の内容', goodPoints: '良かった', improvements: '', handover: '資料を先に配る', version: null } });
  }

  // API
  const urls = [
    `/api/activities?month=${month}`, '/api/activities/next', '/api/members', `/api/members/${ids[0]}/participation?year=${month.slice(0, 4)}`,
    `/api/fees?month=${month}`, `/api/balance/month?month=${month}`, `/api/balance/year?year=${month.slice(0, 4)}`, '/api/notices',
    `/api/reservations?month=${month}`, `/api/venue/day?date=${dayFromToday(0)}`, '/api/notes/search?q=%E8%B3%87%E6%96%99', `/api/expenses?month=${month}`,
  ];
  const slow: string[] = [];
  for (const url of urls) {
    await timed(request, url); // 1 回目（準備運動）
    const ms = Math.max(await timed(request, url), await timed(request, url));
    console.log(`API ${ms} ms  ${url}`);
    if (ms >= LIMIT_MS) slow.push(`${url}: ${ms} ms`);
  }

  // 画面（タブを開いて、中身が出るまで）
  const t0 = Date.now();
  await page.goto('/');
  await expect(page.getByRole('tab', { name: '活動' })).toBeVisible();
  await expect(page.getByText('読み込み中')).toHaveCount(0);
  console.log(`画面 ${Date.now() - t0} ms  最初に開く`);
  const screens: [string, () => Promise<void>][] = [
    ['メンバー', () => expect(page.getByRole('button', { name: /架空 量99 在籍/ })).toBeVisible()],
    ['会費', () => expect(page.locator('[id="panel-会費"]').getByText('架空 量99')).toBeVisible()],
    ['会場', () => expect(page.getByTestId('day-table').getByRole('listitem')).toHaveCount(4)],
    ['収支', () => expect(page.getByText('前月からの繰越').first()).toBeVisible()],
    ['活動', () => expect(page.getByText('読み込み中')).toHaveCount(0)],
  ];
  for (const [name, ready] of screens) {
    const s = Date.now();
    await page.getByRole('tab', { name }).click();
    await ready();
    const ms = Date.now() - s;
    console.log(`画面 ${ms} ms  ${name}`);
    if (ms >= LIMIT_MS) slow.push(`画面 ${name}: ${ms} ms`);
  }
  expect(slow, '1 秒を超えたもの').toEqual([]);
});
