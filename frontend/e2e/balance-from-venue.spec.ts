// 会場の「経費に入れる」（E-2・D-8・D-57、#87）を、本物の画面 → API → DB の道で確かめる。名前はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, dayFromToday, expect, resetDb, test } from './fixtures';

const balance = (page: Page) => page.getByRole('region', { name: '収支' });
const detail = (page: Page) => page.getByRole('region', { name: '予約の詳細' });

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

/** 今日の活動に、第 1 会議室（19:00〜21:00 = 500 円）の予約を作る。confirmed なら確定にする */
async function reserve(request: APIRequestContext, title: string, confirmed: boolean) {
  const day = dayFromToday(0);
  const activityId = await addActivityByApi(request, title, day);
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number; name: string }[];
  const room = rooms.find((r) => r.name === '第 1 会議室');
  if (!room) throw new Error('部屋が無い');
  const res = await request.post('/api/reservations', {
    data: { activityId, roomId: room.id, reservedOn: day, startTime: '19:00', endTime: '21:00' },
  });
  expect(res.status()).toBe(201);
  const created = (await res.json()) as { id: number; version: number };
  if (confirmed) {
    const ok = await request.put(`/api/reservations/${created.id}/status`, { data: { status: 'CONFIRMED', version: created.version } });
    expect(ok.status()).toBe(200);
  }
  return created;
}

async function openReservation(page: Page, title: string) {
  await page.goto('/');
  await page.getByRole('tab', { name: '会場' }).click();
  await page.getByRole('region', { name: '予約の一覧' }).getByRole('button', { name: new RegExp(title) }).click();
  await expect(detail(page).getByRole('heading', { name: /の予約/ })).toBeVisible();
}

test('確定の予約の「経費に入れる」で、収支のタブに入った状態の登録が開き、保存すると経費に入る', async ({ page, request }) => {
  await reserve(request, '架空の会場の会', true);
  await openReservation(page, '架空の会場の会');
  await detail(page).getByRole('button', { name: '経費に入れる' }).click();

  await expect(page.getByRole('tab', { name: '収支' })).toHaveAttribute('aria-selected', 'true');
  const form = page.getByRole('form', { name: '経費を足す' });
  await expect(form).toBeVisible();
  await expect(form.getByLabel('日付（必須）')).toHaveValue(dayFromToday(0));
  await expect(form.getByLabel('区分（必須）')).toHaveValue('FACILITY');
  await expect(form.getByLabel('金額（円・必須）')).toHaveValue('500');
  await expect(form.getByLabel(/^メモ/)).toHaveValue('架空の会場の会（第 1 会議室）');
  await expect(form).toContainText('会場の予約から入れています');
  await page.screenshot({ path: 'test-results/balance-from-venue.png', fullPage: true });

  // 実際に払った額が違えば、直してから保存できる（D-8）
  await form.getByLabel('金額（円・必須）').fill('650');
  await form.getByRole('button', { name: '追加する', exact: true }).click();
  await expect(balance(page).getByRole('status')).toContainText('650 円');
  await expect(balance(page).locator('.card', { hasText: '支出' })).toContainText('650 円');
  await expect(balance(page).getByText('（会場の予約から）')).toBeVisible();
});

test('2 回目は「もう入れてあります」と確かめる。やめれば入らず、確かめれば 2 件目も入る', async ({ page, request }) => {
  await reserve(request, '架空の会場の会', true);
  await openReservation(page, '架空の会場の会');
  await detail(page).getByRole('button', { name: '経費に入れる' }).click();
  await page.getByRole('button', { name: '追加する', exact: true }).click();
  await expect(balance(page).getByRole('status')).toContainText('を足しました');

  await page.getByRole('tab', { name: '会場' }).click();
  await detail(page).getByRole('button', { name: '経費に入れる' }).click();
  const form = page.getByRole('form', { name: '経費を足す' });
  await expect(form).toBeVisible();

  let message = '';
  page.once('dialog', (d) => {
    message = d.message();
    void d.dismiss();
  });
  await form.getByRole('button', { name: '追加する', exact: true }).click();
  await expect.poll(() => message).toContain('もう経費に入れてあります');
  await expect(balance(page).locator('.card', { hasText: '支出' })).toContainText('500 円'); // 1 件のまま
  await expect(form).toBeVisible(); // 書きかけは残る

  page.once('dialog', (d) => void d.accept());
  await form.getByRole('button', { name: '追加する', exact: true }).click();
  await expect(balance(page).locator('.card', { hasText: '支出' })).toContainText('1,000 円');
});

test('収支のタブに書きかけがある時は、タブを移る前に確かめる。やめると会場のタブに残る', async ({ page, request }) => {
  await reserve(request, '架空の会場の会', true);
  await page.goto('/');
  await page.getByRole('tab', { name: '収支' }).click();
  await balance(page).getByRole('button', { name: '＋ 経費を足す' }).click();
  await page.getByLabel('金額（円・必須）').fill('123');
  await page.getByRole('tab', { name: '会場' }).click();
  await page.getByRole('region', { name: '予約の一覧' }).getByRole('button', { name: /架空の会場の会/ }).click();

  page.once('dialog', (d) => void d.dismiss());
  await detail(page).getByRole('button', { name: '経費に入れる' }).click();
  await expect(page.getByRole('tab', { name: '会場' })).toHaveAttribute('aria-selected', 'true'); // 移らない

  page.once('dialog', (d) => void d.accept());
  await detail(page).getByRole('button', { name: '経費に入れる' }).click();
  await expect(page.getByRole('tab', { name: '収支' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('金額（円・必須）')).toHaveValue('500'); // 書きかけは捨てて、予約の金額に
});

test('申請中の予約には「経費に入れる」が出ない。確定した後に出る', async ({ page, request }) => {
  await reserve(request, '架空の申請中の会', false);
  await openReservation(page, '架空の申請中の会');
  await expect(detail(page).getByRole('button', { name: '経費に入れる' })).toHaveCount(0);
  await detail(page).getByRole('button', { name: /確定/ }).click();
  await expect(detail(page).getByRole('button', { name: '経費に入れる' })).toBeVisible();
});

test('別のウィンドウでキャンセルされた予約は、保存で断られ、入力は残る', async ({ page, request }) => {
  const created = await reserve(request, '架空の会場の会', true);
  await openReservation(page, '架空の会場の会');
  await detail(page).getByRole('button', { name: '経費に入れる' }).click();
  const cancelled = await request.put(`/api/reservations/${created.id}/status`, { data: { status: 'CANCELLED', version: created.version + 1 } });
  expect(cancelled.status()).toBe(200); // 別のウィンドウでキャンセルした
  await page.getByRole('button', { name: '追加する', exact: true }).click();
  await expect(balance(page).getByRole('alert')).toContainText('確定した予約だけ');
  await expect(page.getByRole('form', { name: '経費を足す' })).toBeVisible(); // 入力は残る
});

// ---- キャンセルの前の知らせ（4.3・#90） ----

async function addExpenseFromReservation(request: APIRequestContext, reservationId: number) {
  const res = await request.post('/api/expenses', {
    data: { reservationId, spentOn: dayFromToday(0), category: 'FACILITY', amount: 500, memo: '' },
  });
  expect(res.status()).toBe(201);
}

async function expenseCount(request: APIRequestContext) {
  const month = dayFromToday(0).slice(0, 7);
  return ((await (await request.get(`/api/expenses?month=${month}`)).json()) as unknown[]).length;
}

test('経費に入れた予約をキャンセルにする前に、経費が残ることを知らせる。経費は消えない', async ({ page, request }) => {
  const created = await reserve(request, '架空の会場の会', true);
  await addExpenseFromReservation(request, created.id);
  await openReservation(page, '架空の会場の会');

  let message = '';
  page.once('dialog', (d) => {
    message = d.message();
    void d.accept();
  });
  await detail(page).getByRole('button', { name: 'キャンセルにする' }).click();
  await expect(detail(page).getByText('「キャンセル」にしました')).toBeVisible();
  expect(message).toContain('経費が 1 件あります');
  expect(message).toContain('自動では消えません');
  expect(await expenseCount(request)).toBe(1);
});

test('知らせで「やめる」を選ぶと、予約は確定のまま', async ({ page, request }) => {
  const created = await reserve(request, '架空の会場の会', true);
  await addExpenseFromReservation(request, created.id);
  await openReservation(page, '架空の会場の会');

  page.once('dialog', (d) => void d.dismiss());
  await detail(page).getByRole('button', { name: 'キャンセルにする' }).click();
  await expect(detail(page).getByRole('button', { name: 'キャンセルにする' })).toBeEnabled();
  await expect(detail(page).getByText('状態: 確定')).toBeVisible();
});

test('経費の無い予約には、経費のことを書かない', async ({ page, request }) => {
  await reserve(request, '架空の会場の会', true);
  await openReservation(page, '架空の会場の会');
  let message = '';
  page.once('dialog', (d) => {
    message = d.message();
    void d.accept();
  });
  await detail(page).getByRole('button', { name: 'キャンセルにする' }).click();
  await expect(detail(page).getByText('「キャンセル」にしました')).toBeVisible();
  expect(message).not.toContain('経費');
});

test('今の経費の数を読めない時は、「確かめられなかった」と知らせる', async ({ page, request }) => {
  await reserve(request, '架空の会場の会', true);
  await openReservation(page, '架空の会場の会');
  await page.route('**/api/activities/*/reservations', (route) => route.abort());

  let message = '';
  page.once('dialog', (d) => {
    message = d.message();
    void d.dismiss();
  });
  await detail(page).getByRole('button', { name: 'キャンセルにする' }).click();
  await expect.poll(() => message).toContain('確かめられませんでした');
  await expect(detail(page).getByText('状態: 確定')).toBeVisible();
});

test('別のウィンドウで先に変えられた予約は、確認を出さずに送り、断られる', async ({ page, request }) => {
  const created = await reserve(request, '架空の会場の会', true);
  await openReservation(page, '架空の会場の会');
  const changed = await request.put(`/api/reservations/${created.id}/status`, { data: { status: 'CANCELLED', version: created.version + 1 } });
  expect(changed.status()).toBe(200);

  let dialogs = 0;
  page.on('dialog', (d) => {
    dialogs += 1;
    void d.dismiss();
  });
  await detail(page).getByRole('button', { name: 'キャンセルにする' }).click();
  await expect(page.getByRole('alert')).toBeVisible(); // 古い版は API が断る
  expect(dialogs).toBe(0);
});

test('開きっぱなしの古い画面でも、後から入れた経費を知らせる', async ({ page, request }) => {
  const created = await reserve(request, '架空の会場の会', true);
  await openReservation(page, '架空の会場の会'); // この時点で経費は 0 件
  await addExpenseFromReservation(request, created.id); // 別のウィンドウで経費に入れた

  let message = '';
  page.once('dialog', (d) => {
    message = d.message();
    void d.accept();
  });
  await detail(page).getByRole('button', { name: 'キャンセルにする' }).click();
  await expect(detail(page).getByText('「キャンセル」にしました')).toBeVisible();
  expect(message).toContain('経費が 1 件あります');
});
