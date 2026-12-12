// 「気をつけること」の帯に出る、申請中のままの予約（R-2・H-2・D-53、#79）を、本物の画面 → API → DB の道で確かめる。名前はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, dayFromToday, expect, resetDb, test } from './fixtures';

const bar = (page: Page) => page.getByRole('region', { name: '気をつけること' });
const detail = (page: Page) => page.getByRole('region', { name: '予約の詳細' });

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

async function reserveByApi(request: APIRequestContext, title: string, days: number): Promise<{ id: number; version: number }> {
  const day = dayFromToday(days);
  const activityId = await addActivityByApi(request, title, day);
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number; name: string }[];
  const room = rooms.find((r) => r.name === '第 1 会議室');
  if (!room) throw new Error('部屋が無い');
  const res = await request.post('/api/reservations', {
    data: { activityId, roomId: room.id, reservedOn: day, startTime: '19:00', endTime: '21:00' },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number; version: number };
}

test('申請中のままの予約を帯に 1 つにまとめて出し、押すと会場のタブで一番早い予約を開く。確定にすると消える', async ({ page, request }) => {
  await reserveByApi(request, '架空の遅い会', 20);
  await reserveByApi(request, '架空の早い会', 9); // 準備の帯（7 日後まで）には入らない日
  await page.goto('/');
  const pending = bar(page).getByRole('button', { name: /申請中の予約 2 件/ });
  await expect(pending).toBeVisible();
  // 帯は件数と予約の日だけ（D-69）。どの活動かは「一覧」で見える。日付は、活動の日ではなく予約の日（ずれることがある）
  await expect(pending).not.toContainText('架空の早い会');
  const list = page.getByRole('region', { name: '気をつけることの一覧' });
  await bar(page).getByRole('button', { name: /^一覧（/ }).click();
  await expect(list).toContainText('一番早い予約:');
  await expect(list).toContainText('架空の早い会');
  await expect(list).not.toContainText('架空の遅い会');
  await bar(page).getByRole('button', { name: '一覧を閉じる' }).click();
  await page.screenshot({ path: 'test-results/notice-pending.png', fullPage: true });

  // 別のタブからでも、押すと会場のタブで、その予約が開く
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await pending.click();
  await expect(page.getByRole('tab', { name: '会場' })).toHaveAttribute('aria-selected', 'true');
  await expect(detail(page).getByRole('heading', { name: /架空の早い会の予約/ })).toBeVisible();

  // 確定にすると、帯の数が減る（保存のたびに帯を読み直す）。もう 1 つも確定にすると、帯から消える
  await detail(page).getByRole('button', { name: '確定にする' }).click();
  await expect(bar(page).getByRole('button', { name: /申請中の予約 1 件/ })).toBeVisible();
  await bar(page).getByRole('button', { name: /^一覧（/ }).click();
  await expect(list).toContainText('架空の遅い会');
});

test('確定・不可・キャンセルの予約は出さない。申請中が無ければ帯に出ない', async ({ page, request }) => {
  const a = await reserveByApi(request, '架空の確定の会', 3);
  const b = await reserveByApi(request, '架空の不可の会', 4);
  const c = await reserveByApi(request, '架空のキャンセルの会', 5);
  for (const [r, status] of [[a, 'CONFIRMED'], [b, 'REJECTED'], [c, 'CANCELLED']] as const) {
    const res = await request.put(`/api/reservations/${r.id}/status`, { data: { status, version: r.version } });
    expect(res.status()).toBe(200);
  }
  await page.goto('/');
  await expect(bar(page).getByRole('button', { name: /申請中の予約/ })).toHaveCount(0);
});
