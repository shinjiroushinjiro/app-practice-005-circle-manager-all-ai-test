// 会場予約 その 3（R-5 重なりの警告・R-7 活動とのずれ・R-8 日ごとの空きの表、D-45〜D-52、#74）を、
// 本物の画面 → API → テスト専用の DB の道で確かめる。団体名・題名・理由はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, showAddPanel, test } from './fixtures';

const NETWORK = 'サーバーにつながりませんでした';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const detail = (page: Page) => page.getByRole('region', { name: '予約の詳細' });
const table = (page: Page) => page.getByTestId('day-table');
const warnings = (page: Page) => page.getByTestId('venue-warnings');
const openVenue = (page: Page) => page.getByRole('tab', { name: '会場' }).click();

async function roomId(request: APIRequestContext, name: string): Promise<number> {
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number; name: string }[];
  const room = rooms.find((r) => r.name === name);
  if (!room) throw new Error(`部屋が無い: ${name}`);
  return room.id;
}

async function otherByApi(request: APIRequestContext, room: number, day: string, start: string, end: string, label: string) {
  const res = await request.post('/api/other-reservations', {
    data: { roomId: room, reservedOn: day, startTime: start, endTime: end, label },
  });
  expect(res.status()).toBe(201);
}

async function closedByApi(request: APIRequestContext, room: number | null, day: string, reason: string) {
  const res = await request.post('/api/closed-days', { data: { roomId: room, closedOn: day, reason } });
  expect(res.status()).toBe(201);
}

async function reserveByApi(request: APIRequestContext, activityId: number, room: number, day: string, start = '19:00', end = '21:00') {
  const res = await request.post('/api/reservations', {
    data: { activityId, roomId: room, reservedOn: day, startTime: start, endTime: end },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number; version: number };
}

async function startNew(page: Page, activity: RegExp, room: string) {
  await showAddPanel(page);
  await expect(detail(page).getByLabel('活動（必須）').locator('option', { hasText: activity }).first()).toBeAttached();
  await expect(detail(page).getByLabel('部屋（必須）').locator('option', { hasText: room }).first()).toBeAttached();
  const options = await detail(page).getByLabel('活動（必須）').locator('option').allTextContents();
  await detail(page).getByLabel('活動（必須）').selectOption({ label: options.find((o) => activity.test(o)) ?? '' });
  await detail(page).getByLabel('部屋（必須）').selectOption({ label: (await detail(page).getByLabel('部屋（必須）').locator('option').allTextContents()).find((o) => o.startsWith(room)) ?? '' });
}

test('他団体の予約と重なる時間にすると、保存する前に黄色で知らせ、保存はできる。ぴったり接すれば出ない（R-5・D-47）', async ({ page, request }) => {
  const day = dayFromToday(3);
  await addActivityByApi(request, '架空の読書会', day);
  await otherByApi(request, await roomId(request, '第 1 会議室'), day, '18:00', '20:00', '架空の囲碁クラブ');
  await page.goto('/');
  await openVenue(page);

  await startNew(page, /架空の読書会/, '第 1 会議室');
  await expect(warnings(page)).toContainText('他団体の予約と重なっています（18:00〜20:00 架空の囲碁クラブ）');
  await expect(warnings(page)).toContainText('保存はできます');
  // 右で入れている時間が、空きの表の上に印で出る
  await expect(page.getByTestId('day-marker')).toBeVisible();

  // ぴったり接する（20:00〜22:00）なら、重なりの警告は出ない
  await detail(page).getByLabel('開始（15 分ごと）').fill('20:00');
  await detail(page).getByLabel('終了').fill('22:00');
  await expect(warnings(page).getByText('他団体の予約と重なっています')).toHaveCount(0);

  // 重なる時間に戻して、警告があっても保存できる
  await detail(page).getByLabel('開始（15 分ごと）').fill('19:00');
  await detail(page).getByLabel('終了').fill('21:00');
  await expect(warnings(page)).toContainText('他団体の予約と重なっています');
  await detail(page).getByRole('button', { name: '追加する' }).click();
  await expect(detail(page).getByRole('status').filter({ hasText: '保存しました' })).toBeVisible();
  await expect(warnings(page)).toContainText('他団体の予約と重なっています'); // 保存した後も、警告は残る
  await page.screenshot({ path: 'test-results/venue-warning.png', fullPage: true });
});

test('利用不可日と、部屋が出席予定より小さい時も警告する（R-5・D-46・D-48）', async ({ page, request }) => {
  const day = dayFromToday(3);
  for (let i = 1; i <= 7; i++) await addMemberByApi(request, `架空 メンバー${i}`);
  await addActivityByApi(request, '架空の読書会', day);
  await closedByApi(request, null, day, '架空の点検');
  await page.goto('/');
  await openVenue(page);

  await startNew(page, /架空の読書会/, '小会議室');
  await expect(warnings(page)).toContainText('この日は利用不可日です（架空の点検）');
  await expect(warnings(page)).toContainText('部屋が小さいです（収容 6 人・出席予定 7 人）');
  await detail(page).getByLabel('部屋（必須）').selectOption({ label: '第 2 会議室（20 名・2 時間 800 円）' });
  await expect(warnings(page)).not.toContainText('部屋が小さいです');
  await expect(warnings(page)).toContainText('利用不可日です'); // 利用不可日は、部屋を変えても当たる
});

test('空きの表: 自分たち・他団体・利用不可日が、部屋ごとに文字つきで並び、日付を変えると変わる（R-8・D-50・D-51）', async ({ page, request }) => {
  const day = dayFromToday(3);
  const room1 = await roomId(request, '第 1 会議室');
  const a = await addActivityByApi(request, '架空の読書会', day);
  await reserveByApi(request, a, room1, day);
  await otherByApi(request, await roomId(request, '小会議室'), day, '10:00', '12:00', '架空の囲碁クラブ');
  await closedByApi(request, await roomId(request, '多目的室'), day, '架空の点検');
  await page.goto('/');
  await openVenue(page);

  await page.locator('#day-date').fill(day);
  const t = table(page);
  await expect(t.getByRole('button', { name: '申請中 19:00〜21:00 架空の読書会' })).toBeVisible();
  await expect(t.getByRole('button', { name: '他団体 10:00〜12:00 架空の囲碁クラブ' })).toBeVisible();
  await expect(t.getByRole('button', { name: /^利用不可・架空の点検/ })).toBeVisible();
  // 4 つの部屋が縦に並ぶ
  await expect(t.getByRole('listitem')).toHaveCount(4);
  await expect(t.getByRole('listitem', { name: /^第 1 会議室/ }).getByRole('button')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/venue-day-table.png', fullPage: true });

  // 別の日は、空き
  await page.locator('#day-date').fill(dayFromToday(5));
  await expect(t.locator('.dt-item')).toHaveCount(0);
  await expect(t.getByRole('listitem')).toHaveCount(4);

  // 表の予約を押すと、一覧のその行（予約の詳細）が開く（D-51）
  await page.locator('#day-date').fill(day);
  await t.getByRole('button', { name: '申請中 19:00〜21:00 架空の読書会' }).click();
  await expect(detail(page).getByRole('heading', { name: /架空の読書会の予約/ })).toBeVisible();
});

test('全部の部屋の利用不可日は、4 つの部屋すべての行を塞ぐ（D-48・D-51）', async ({ page, request }) => {
  const day = dayFromToday(3);
  await closedByApi(request, null, day, '架空の休館');
  await page.goto('/');
  await openVenue(page);
  await page.locator('#day-date').fill(day);
  await expect(table(page).getByRole('button', { name: /^利用不可（全部の部屋）・架空の休館/ })).toHaveCount(4);
});

test('キャンセルした予約は、空きの表に出さない（D-51）', async ({ page, request }) => {
  const day = dayFromToday(3);
  const a = await addActivityByApi(request, '架空の読書会', day);
  const r = await reserveByApi(request, a, await roomId(request, '第 1 会議室'), day);
  const res = await request.put(`/api/reservations/${r.id}/status`, { data: { status: 'CANCELLED', version: r.version } });
  expect(res.status()).toBe(200);
  await page.goto('/');
  await openVenue(page);
  await page.locator('#day-date').fill(day);
  await expect(table(page).getByRole('listitem')).toHaveCount(4);
  await expect(table(page).locator('.dt-item')).toHaveCount(0);
});

test('時間が重なる予約は、表で別の段に分かれ、どちらも押せる', async ({ page, request }) => {
  const day = dayFromToday(3);
  const room1 = await roomId(request, '第 1 会議室');
  const a = await addActivityByApi(request, '架空の読書会', day);
  await reserveByApi(request, a, room1, day); // 19:00〜21:00
  await otherByApi(request, room1, day, '18:00', '20:00', '架空の囲碁クラブ');
  await page.goto('/');
  await openVenue(page);
  await page.locator('#day-date').fill(day);
  const own = table(page).getByRole('button', { name: '申請中 19:00〜21:00 架空の読書会' });
  const other = table(page).getByRole('button', { name: '他団体 18:00〜20:00 架空の囲碁クラブ' });
  await expect(own).toBeVisible();
  await expect(other).toBeVisible();
  // 重なっていても、上下にずれていて、隠れない
  const [a1, b1] = [await own.boundingBox(), await other.boundingBox()];
  expect(a1 && b1 && (a1.y + a1.height <= b1.y || b1.y + b1.height <= a1.y)).toBe(true);
  await other.click(); // 下に隠れず、押せる
  await expect(detail(page).getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();
});

test('表の範囲（8:00〜22:00）に入らない予約は、隠さず文字で知らせる（D-50）', async ({ page, request }) => {
  const day = dayFromToday(3);
  await otherByApi(request, await roomId(request, '小会議室'), day, '06:00', '09:00', '架空の早朝教室'); // 一部はみ出す
  await otherByApi(request, await roomId(request, '第 1 会議室'), day, '22:00', '23:00', '架空の夜間教室'); // 全部はみ出す
  await page.goto('/');
  await openVenue(page);
  await page.locator('#day-date').fill(day);
  const note = table(page).getByRole('status').filter({ hasText: '表の範囲（8:00〜22:00）に入らない予約があります' });
  await expect(note).toContainText('小会議室 06:00〜09:00');
  await expect(note).toContainText('第 1 会議室 22:00〜23:00');
  // 一部はみ出す予約は、範囲の中だけ表に出る。全部はみ出す予約は、表に出ない（文字だけ）
  await expect(table(page).getByRole('button', { name: /他団体 06:00〜09:00/ })).toBeVisible();
  await expect(table(page).getByRole('button', { name: /他団体 22:00〜23:00/ })).toHaveCount(0);
});

test('日付を変えた直後は、前の日の表を出さず、読み込み中にする（D-52）', async ({ page, request }) => {
  const day = dayFromToday(3);
  const other = dayFromToday(5);
  const a = await addActivityByApi(request, '架空の読書会', day);
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'), day);
  await page.goto('/');
  await openVenue(page);
  await page.locator('#day-date').fill(day);
  await expect(table(page).getByRole('button', { name: /架空の読書会/ })).toBeVisible();

  await page.route('**/api/venue/day*', async (route) => {
    if (route.request().url().includes(other)) await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });
  await page.locator('#day-date').fill(other);
  await expect(table(page).getByText('読み込み中…')).toBeVisible();
  await expect(table(page).locator('.dt-item')).toHaveCount(0); // 前の日の予約が、残って見えない
  await expect(table(page).getByRole('listitem')).toHaveCount(4);
});

test('空きの表が読み込めない時は、空きがあるように見せず、もう一度で読み込める（D-52）', async ({ page }) => {
  await page.goto('/');
  await page.route('**/api/venue/day*', (route) => route.fulfill({ status: 502, body: '' }));
  await openVenue(page);
  await expect(table(page).getByRole('alert')).toContainText(`その日の空きを読み込めませんでした: ${NETWORK}`);
  await expect(table(page).getByRole('listitem')).toHaveCount(0); // 部屋の行（空き）を出さない
  await page.unroute('**/api/venue/day*');
  await table(page).getByRole('button', { name: 'もう一度読み込む' }).click();
  await expect(table(page).getByRole('listitem')).toHaveCount(4);
});

test('ある日の読み込みの失敗は、別の日に持ち越さない（D-52）', async ({ page }) => {
  const bad = dayFromToday(3);
  const good = dayFromToday(4);
  await page.goto('/');
  await page.route('**/api/venue/day*', async (route) => {
    if (route.request().url().includes(`date=${bad}`)) {
      await route.fulfill({ status: 502, body: '' });
      return;
    }
    await new Promise((r) => setTimeout(r, 1200)); // 別の日の読み込みを遅らせて、読み込み中の様子を見る
    await route.continue();
  });
  await openVenue(page);
  await page.locator('#day-date').fill(bad);
  await expect(table(page).getByRole('alert')).toContainText('読み込めませんでした');
  await page.locator('#day-date').fill(good);
  // 別の日を読み込んでいる間は、前の日の失敗の文を出さず、読み込み中にする
  await expect(table(page).getByText('読み込み中…')).toBeVisible();
  await expect(table(page).getByRole('alert')).toHaveCount(0);
  await expect(table(page).getByRole('listitem')).toHaveCount(4);
});

test('警告の問い合わせが失敗しても、確かめられなかったと知らせ、保存はできる（D-45）', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await openVenue(page);
  await page.route('**/api/reservations/check', (route) => route.fulfill({ status: 502, body: '' }));
  await startNew(page, /架空の読書会/, '第 1 会議室');
  await expect(warnings(page)).toContainText(`重なりなどを確かめられませんでした: ${NETWORK}`);
  await detail(page).getByRole('button', { name: '追加する' }).click();
  await expect(detail(page).getByRole('status').filter({ hasText: '保存しました' })).toBeVisible();
});

test('活動の日付・時刻を変えると、会場の箱がずれを知らせる。予約は変わらない（R-7・D-49）', async ({ page, request }) => {
  const day = dayFromToday(3);
  const a = await addActivityByApi(request, '架空の読書会', day);
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'), day);
  await page.goto('/');
  const box = page.getByRole('region', { name: /^会場/ });
  await expect(box.getByTestId('venue-mismatch')).toHaveCount(0);

  // 活動を、別の時刻に直す（画面から）
  const activity = page.getByRole('region', { name: '活動の詳細' });
  await activity.getByRole('button', { name: '編集' }).click();
  await activity.getByLabel('開始（15 分ごと）').fill('10:00');
  await activity.getByLabel('終了').fill('12:00');
  await activity.getByRole('button', { name: '保存', exact: true }).click();
  await expect(box.getByTestId('venue-mismatch')).toContainText('活動の日付・時刻とずれています');
  await expect(box.getByTestId('venue-mismatch')).toContainText('予約は自動では変わりません');
  await expect(box.getByText('19:00〜21:00 第 1 会議室')).toBeVisible(); // 予約は、そのまま
  await page.screenshot({ path: 'test-results/venue-mismatch.png', fullPage: true });
});
