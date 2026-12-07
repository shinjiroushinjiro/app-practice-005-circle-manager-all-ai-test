// 「気をつけること」の帯に出る、近い活動の未完了の準備（T-3・H-2・D-31、#56）を、本物の画面 → API → DB の道で確かめる。名前はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, dayFromToday, expect, resetDb, test } from './fixtures';

const bar = (page: Page) => page.getByRole('region', { name: '気をつけること' });
const detail = (page: Page) => page.getByRole('region', { name: '活動の詳細' });

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

async function activityWithTasks(request: APIRequestContext, title: string, days: number, tasks: string[]) {
  const id = await addActivityByApi(request, title, dayFromToday(days));
  for (const content of tasks) {
    const res = await request.post(`/api/activities/${id}/tasks`, { data: { content } });
    expect(res.status()).toBe(201);
  }
  return id;
}

test('近い活動の未完了の準備を出し、押すと活動のタブでその活動を選ぶ。完了にすると帯から消える', async ({ page, request }) => {
  await activityWithTasks(request, '架空の近い会', 2, ['鍵を借りる', '資料を印刷する']);
  await activityWithTasks(request, '架空の次の会', 5, ['お菓子を買う']);
  await activityWithTasks(request, '架空の遠い会', 9, ['まだ先の準備']); // 8 日後より先は出さない

  await page.goto('/');
  await expect(bar(page).getByRole('button', { name: /架空の近い会の準備 未完了 2 件/ })).toBeVisible();
  const next = bar(page).getByRole('button', { name: /架空の次の会の準備 未完了 1 件/ });
  await expect(next).toBeVisible();
  await expect(bar(page).getByText('架空の遠い会')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/notice-prep.png', fullPage: true });

  // ほかのタブからでも、押すと活動のタブでその活動を選ぶ
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await next.click();
  await expect(page.getByRole('tab', { name: '活動' })).toHaveAttribute('aria-selected', 'true');
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の次の会');
  await expect(page.getByRole('region', { name: /^準備/ }).getByText('お菓子を買う')).toBeVisible();

  // 完了にすると、帯から消える（保存のたびに帯を読み直す。D-26）
  await page.getByRole('checkbox', { name: 'お菓子を買う' }).click();
  await expect(bar(page).getByText('架空の次の会')).toHaveCount(0);
  await expect(bar(page).getByRole('button', { name: /架空の近い会の準備 未完了 2 件/ })).toBeVisible();
});

test('書きかけがある時に押すと確かめ、やめると移らず書きかけも残る', async ({ page, request }) => {
  await activityWithTasks(request, '架空の近い会', 2, ['鍵を借りる']);
  await activityWithTasks(request, '架空の次の会', 5, ['お菓子を買う']);
  await page.goto('/');
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の近い会');

  await detail(page).getByRole('button', { name: '編集' }).click();
  await page.getByLabel(/^題名/).fill('架空の近い会（書きかけ）');
  page.once('dialog', (d) => void d.dismiss());
  await bar(page).getByRole('button', { name: /架空の次の会の準備/ }).click();
  await expect(page.getByLabel(/^題名/)).toHaveValue('架空の近い会（書きかけ）');
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の近い会');

  page.once('dialog', (d) => void d.accept());
  await bar(page).getByRole('button', { name: /架空の次の会の準備/ }).click();
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の次の会');
});

test('ほかのタブで書きかけがある時に押してやめると、見ていたタブに残る（タブを先に切り替えない）', async ({ page, request }) => {
  await activityWithTasks(request, '架空の近い会', 2, ['鍵を借りる']);
  await activityWithTasks(request, '架空の次の会', 5, ['お菓子を買う']);
  await page.goto('/');
  await detail(page).getByRole('button', { name: '編集' }).click();
  await page.getByLabel(/^題名/).fill('架空の近い会（書きかけ）');
  await page.getByRole('tab', { name: 'メンバー' }).click();

  page.once('dialog', (d) => void d.dismiss());
  await bar(page).getByRole('button', { name: /架空の次の会の準備/ }).click();
  await expect(page.getByRole('tab', { name: 'メンバー' })).toHaveAttribute('aria-selected', 'true');

  // 承知すると、活動のタブでその活動を開く
  page.once('dialog', (d) => void d.accept());
  await bar(page).getByRole('button', { name: /架空の次の会の準備/ }).click();
  await expect(page.getByRole('tab', { name: '活動' })).toHaveAttribute('aria-selected', 'true');
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の次の会');
});

test('他の画面で消された活動を帯から開くと「見つかりません」と出る', async ({ page, request }) => {
  await activityWithTasks(request, '架空の近い会', 2, ['鍵を借りる']);
  const gone = await activityWithTasks(request, '架空の消される会', 5, ['お菓子を買う']);
  await page.goto('/');
  const item = bar(page).getByRole('button', { name: /架空の消される会の準備/ });
  await expect(item).toBeVisible();

  const res = await request.delete(`/api/activities/${gone}?version=0`);
  expect(res.status()).toBe(204);
  await item.click();
  await expect(page.getByRole('alert')).toContainText('見つかりません');
});

test('中止の活動の準備は、帯に出ない（D-31）', async ({ page, request }) => {
  const id = await activityWithTasks(request, '架空の中止の会', 2, ['鍵を借りる']);
  const res = await request.put(`/api/activities/${id}/cancelled`, { data: { cancelled: true, version: 0 } });
  expect(res.status()).toBe(200);
  await page.goto('/');
  await expect(bar(page)).toContainText('今はありません');
});
