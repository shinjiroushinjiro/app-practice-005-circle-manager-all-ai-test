// 「気をつけること」の帯（H-2）を、本物の画面 → API → テスト専用の DB の道で確かめる（#41）。名前はすべて架空。
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';
import type { Page } from '@playwright/test';

const bar = (page: Page) => page.getByRole('region', { name: '気をつけること' });

/** 先月（2026-11 の形）と、その見出し（2026 年 11 月） */
function lastMonth(): { month: string; label: string } {
  const [y, m] = dayFromToday(0).split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 2, 10));
  return { month: d.toISOString().slice(0, 7), label: `${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月` };
}

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

test('気をつけることが無ければ「今はありません」', async ({ page }) => {
  await page.goto('/');
  await expect(bar(page)).toContainText('今はありません');
});

test('先月の未払いを出し、押すと会費のタブのその月を開く。記録すると帯から消える', async ({ page, request }) => {
  const lm = lastMonth();
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', `${lm.month}-10`);

  await page.goto('/');
  const item = bar(page).getByRole('button', { name: `${lm.label}の会費の未払い 1 人` });
  await expect(item).toBeVisible();
  await page.screenshot({ path: 'test-results/notice-bar.png', fullPage: true });

  // 会費のタブを今月で開いていても、押すと先月へ移る
  await page.getByRole('tab', { name: '会費' }).click();
  await page.getByRole('tab', { name: '活動' }).click();
  await item.click();
  const fees = page.getByRole('region', { name: '会費' });
  await expect(page.getByRole('tab', { name: '会費' })).toHaveAttribute('aria-selected', 'true');
  await expect(fees.getByRole('heading', { name: `${lm.label}の会費` })).toBeVisible();

  // 受け取りを記録すると、帯を読み直して消える
  await fees.getByRole('button', { name: '架空 出田 さんの会費を受け取る' }).click();
  await fees.getByRole('button', { name: '3,000 円 を記録する' }).click();
  await expect(bar(page)).toContainText('今はありません');
});

test('他の画面で記録されたら、タブを移った時に帯を読み直す', async ({ page, request }) => {
  const lm = lastMonth();
  const id = await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', `${lm.month}-10`);
  await page.goto('/');
  await expect(bar(page)).toContainText('未払い 1 人');

  const res = await request.post('/api/fees/payments', {
    data: { memberId: id, targetMonth: lm.month, receivedOn: dayFromToday(0), feeVersion: 0 },
  });
  expect(res.status()).toBe(201);
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await expect(bar(page)).toContainText('今はありません');
});

test('読み込めなかったら知らせ、もう一度読み込める', async ({ page }) => {
  await page.route('**/api/notices', (route) => route.abort('connectionrefused'));
  await page.goto('/');
  await expect(bar(page)).toContainText('読み込めませんでした');
  await page.unroute('**/api/notices');
  await bar(page).getByRole('button', { name: 'もう一度読み込む' }).click();
  await expect(bar(page)).toContainText('今はありません');
});
