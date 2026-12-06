// 活動の詳細の折りたたみ（出欠・準備。#66）を、本物の画面で確かめる。名前・題名はすべて架空。
import type { Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const attendanceHead = (page: Page) => page.getByText(/^出欠: 出席予定/);
// 出欠の表の中の名前（左の一覧などの同じ名前と区別するため、表の中だけを見る）
const member = (page: Page) =>
  page.getByRole('region', { name: '活動の詳細' }).getByRole('cell', { name: '架空 出田', exact: true });
const prepHead = (page: Page) => page.getByRole('region', { name: /^準備/ }).locator('summary');

test('出欠を閉じると表が隠れ、見出しの人数は残る。開くと戻る', async ({ page, request }) => {
  await addMemberByApi(request, '架空 出田');
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await expect(member(page)).toBeVisible();

  await attendanceHead(page).click();
  await expect(member(page)).toBeHidden();
  await expect(attendanceHead(page)).toContainText('出席予定 1 人');

  await attendanceHead(page).click();
  await expect(member(page)).toBeVisible();
});

test('会費の受け取りの入力の途中は、出欠を閉じられない', async ({ page, request }) => {
  await addMemberByApi(request, '架空 出田');
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await page.getByRole('button', { name: '架空 出田 さんの会費を受け取る' }).click();
  await expect(page.getByRole('button', { name: /円 を記録する/ })).toBeVisible();

  await attendanceHead(page).click();
  await expect(member(page)).toBeVisible(); // 入力の途中を、閉じた中に隠さない
  await expect(page.getByRole('button', { name: /円 を記録する/ })).toBeVisible();
});

test('一度閉じたら、別の活動を選んでも閉じたまま', async ({ page, request }) => {
  await addMemberByApi(request, '架空 出田');
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await addActivityByApi(request, '架空の英会話', dayFromToday(4));
  await page.goto('/');
  await attendanceHead(page).click();
  await expect(member(page)).toBeHidden();

  await page.getByRole('button', { name: /架空の英会話/ }).click();
  await expect(page.getByRole('heading', { name: /架空の英会話/ })).toBeVisible();
  await expect(member(page)).toBeHidden();

  // 追加の画面を経由すると、出欠の部品は作り直される。それでも閉じたまま
  await page.getByRole('button', { name: '＋ 追加' }).click();
  await expect(page.getByRole('heading', { name: '活動を追加' })).toBeVisible();
  await page.getByRole('button', { name: /架空の読書会/ }).click();
  await expect(page.getByRole('heading', { name: /架空の読書会/ })).toBeVisible();
  await expect(attendanceHead(page)).toBeVisible();
  await expect(member(page)).toBeHidden();
});

test('準備の書きかけがある間は、閉じられない。消すと閉じられる', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  const prep = page.getByRole('region', { name: /^準備/ });
  await prep.getByLabel(/^準備を足す/).fill('まだ足していない準備');

  await prepHead(page).click();
  await expect(prep.getByLabel(/^準備を足す/)).toBeVisible(); // 書きかけは、閉じた中に隠さない

  await prep.getByLabel(/^準備を足す/).fill('');
  await prepHead(page).click();
  await expect(prep.getByLabel(/^準備を足す/)).toBeHidden();
});

test('閉じた準備の読み込みが失敗したら、開いてエラーを見せる', async ({ page, request }) => {
  const id = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  const res = await request.post(`/api/activities/${id}/tasks`, { data: { content: '鍵を借りる' } });
  expect(res.status()).toBe(201);
  await page.goto('/');
  const prep = page.getByRole('region', { name: /^準備/ });
  await prepHead(page).click();
  await expect(prep.getByLabel(/^準備を足す/)).toBeHidden();

  await page.route('**/api/activities/*/tasks', (route) => route.fulfill({ status: 502, body: '' }));
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await page.getByRole('tab', { name: '活動' }).click(); // 戻ると、読み直す
  await expect(prep.getByRole('alert')).toContainText('サーバーにつながりませんでした');
});

test('準備は、閉じても「済み n / m」が見出しに出る', async ({ page, request }) => {
  const id = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  for (const content of ['鍵を借りる', '資料を印刷する']) {
    const res = await request.post(`/api/activities/${id}/tasks`, { data: { content } });
    expect(res.status()).toBe(201);
  }
  await page.goto('/');
  const prep = page.getByRole('region', { name: /^準備/ });

  await prepHead(page).click();
  await expect(prep.getByLabel(/^準備を足す/)).toBeHidden();
  await expect(prepHead(page)).toContainText('済み 0 / 2');

  await prepHead(page).click();
  await expect(prep.getByLabel(/^準備を足す/)).toBeVisible();
});
