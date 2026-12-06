// 準備タスクを、本物の画面 → API → テスト専用の DB の道で確かめる（要件定義書 2.5 の T-1・T-2、D-27〜D-30、5 章、#54）。
// 名前・題名はすべて架空。日付は「今日（日本）」からの相対。
import type { Page } from '@playwright/test';
import { addActivityByApi, dayFromToday, expect, resetDb, test } from './fixtures';

const NETWORK = 'サーバーにつながりませんでした';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const list = (page: Page) => page.getByRole('region', { name: '活動の一覧' });
const prep = (page: Page) => page.getByRole('region', { name: /^準備/ });

/** 左の一覧から活動を選ぶ。日付が月をまたいでいても、今の月・前の月・次の月の順に探す */
async function openActivity(page: Page, title: string) {
  const item = list(page).getByRole('button', { name: new RegExp(title) });
  for (const step of [null, '前の月', '次の月', '次の月']) {
    if (step) await page.getByRole('button', { name: step }).click();
    const found = await item.waitFor({ state: 'visible', timeout: 1500 }).then(
      () => true,
      () => false,
    );
    if (found) {
      await item.click();
      return;
    }
  }
  throw new Error(`「${title}」が一覧に見つかりません`);
}

async function addTask(page: Page, content: string) {
  await prep(page).getByLabel(/^準備を足す/).fill(content);
  await prep(page).getByRole('button', { name: '足す' }).click();
  await expect(prep(page).getByText(content, { exact: true })).toBeVisible();
}

test('準備を足し、完了にし、直し、消せる。左の一覧の「残り」も変わる（T-1・T-2・D-27）', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await expect(prep(page).getByText('まだ準備はありません')).toBeVisible();
  await expect(list(page).getByText('準備', { exact: false })).toHaveCount(0);

  await addTask(page, '会場の鍵を借りる');
  await addTask(page, '資料を印刷する');
  await expect(prep(page).getByRole('heading', { name: '準備（済み 0 / 2）' })).toBeVisible();
  await expect(list(page).getByText('準備 残り 2')).toBeVisible();
  await page.screenshot({ path: 'test-results/prep-added.png', fullPage: true });

  // 完了にする → 残りが減る。全部済むと「済み」
  await prep(page).getByRole('checkbox', { name: '会場の鍵を借りる' }).click();
  await expect(prep(page).getByRole('heading', { name: '準備（済み 1 / 2）' })).toBeVisible();
  await expect(list(page).getByText('準備 残り 1')).toBeVisible();
  await prep(page).getByRole('checkbox', { name: '資料を印刷する' }).click();
  await expect(list(page).getByText('準備 済み')).toBeVisible();
  await prep(page).getByRole('checkbox', { name: '資料を印刷する' }).click();
  await expect(list(page).getByText('準備 残り 1')).toBeVisible();

  // 直す
  await prep(page).getByRole('button', { name: '「資料を印刷する」を直す' }).click();
  await prep(page).getByLabel('「資料を印刷する」の内容を直す').fill('資料を 20 部印刷する');
  await prep(page).getByRole('button', { name: '保存' }).click();
  await expect(prep(page).getByText('資料を 20 部印刷する')).toBeVisible();

  // 消す（確認でやめると残り、承知すると消える）
  page.once('dialog', (d) => void d.dismiss());
  await prep(page).getByRole('button', { name: '「資料を 20 部印刷する」を消す' }).click();
  await expect(prep(page).getByText('資料を 20 部印刷する')).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await prep(page).getByRole('button', { name: '「資料を 20 部印刷する」を消す' }).click();
  await expect(prep(page).getByText('資料を 20 部印刷する')).toHaveCount(0);
  await expect(list(page).getByText('準備 済み')).toBeVisible();
});

test('空と 101 文字は、送らずに欄の近くに赤で出す', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await prep(page).getByRole('button', { name: '足す' }).click();
  await expect(prep(page).getByText('準備の内容を入れてください')).toBeVisible();
  await prep(page).getByLabel(/^準備を足す/).fill('あ'.repeat(101));
  await prep(page).getByRole('button', { name: '足す' }).click();
  await expect(prep(page).getByText('準備の内容は 100 文字までです')).toBeVisible();
  await expect(prep(page).getByText('まだ準備はありません')).toBeVisible();
});

test('2 つのタブで同じ準備を直すと、後の方を断り、読み直すと新しくなる（D-30）', async ({ page, context, request }) => {
  const id = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await request.post(`/api/activities/${id}/tasks`, { data: { content: '会場の鍵を借りる' } });
  await page.goto('/');
  const other = await context.newPage();
  await other.goto('/');
  await expect(prep(other).getByText('会場の鍵を借りる')).toBeVisible();

  // 先のタブで内容を直す
  await prep(page).getByRole('button', { name: '「会場の鍵を借りる」を直す' }).click();
  await prep(page).getByLabel('「会場の鍵を借りる」の内容を直す').fill('会場の鍵を 2 本借りる');
  await prep(page).getByRole('button', { name: '保存' }).click();
  await expect(prep(page).getByText('会場の鍵を 2 本借りる')).toBeVisible();

  // 開きっぱなしの古いタブで完了にする → 断られる
  await prep(other).getByRole('checkbox', { name: '会場の鍵を借りる' }).click();
  await expect(other.getByRole('alert')).toContainText('他の画面で変わりました');
  await other.screenshot({ path: 'test-results/prep-stale.png', fullPage: true });
  await other.getByRole('button', { name: '読み直す' }).click();
  await expect(prep(other).getByText('会場の鍵を 2 本借りる')).toBeVisible();
  await expect(prep(other).getByRole('checkbox', { name: '会場の鍵を 2 本借りる' })).not.toBeChecked();
  await expect(other.getByRole('alert')).toHaveCount(0);
});

test('他の画面で消された準備を触ると「見つかりません」と出て、読み直すと消える', async ({ page, context, request }) => {
  const id = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await request.post(`/api/activities/${id}/tasks`, { data: { content: '消される準備' } });
  await page.goto('/');
  const other = await context.newPage();
  await other.goto('/');
  await expect(prep(other).getByText('消される準備')).toBeVisible();

  other.once('dialog', (d) => void d.accept());
  await prep(other).getByRole('button', { name: '「消される準備」を消す' }).click();
  await expect(prep(other).getByText('消される準備')).toHaveCount(0);

  await prep(page).getByRole('checkbox', { name: '消される準備' }).click();
  await expect(page.getByRole('alert')).toContainText('見つかりません');
  await page.getByRole('button', { name: '読み直す' }).click();
  await expect(prep(page).getByText('消される準備')).toHaveCount(0);
});

test('通信が切れたら、足せたように見せず、入力を残す', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await page.route('**/api/activities/*/tasks', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 502, body: '' }) : route.continue(),
  );
  await prep(page).getByLabel(/^準備を足す/).fill('通信切れの時に書いた準備');
  await prep(page).getByRole('button', { name: '足す' }).click();
  await expect(page.getByRole('alert')).toContainText(NETWORK);
  await expect(prep(page).getByLabel(/^準備を足す/)).toHaveValue('通信切れの時に書いた準備');
  await expect(prep(page).getByText('まだ準備はあります')).toHaveCount(0);
});

test('中止の活動と過ぎた活動でも準備を足せるが、左の一覧には「準備」を出さない（D-27・D-28）', async ({ page, request }) => {
  const cancelled = await addActivityByApi(request, '架空の中止の会', dayFromToday(3));
  const version = 0;
  await request.put(`/api/activities/${cancelled}/cancelled`, { data: { cancelled: true, version } });
  await request.post(`/api/activities/${cancelled}/tasks`, { data: { content: '中止の準備' } });
  const past = await addActivityByApi(request, '架空の過ぎた会', dayFromToday(-2));
  await request.post(`/api/activities/${past}/tasks`, { data: { content: '過ぎた準備' } });

  await page.goto('/');
  await openActivity(page, '架空の中止の会');
  await expect(prep(page).getByText('中止の活動です')).toBeVisible();
  await addTask(page, '中止の活動にも足せる');
  await expect(list(page).getByRole('button', { name: /架空の中止の会/ })).not.toContainText('準備');

  await openActivity(page, '架空の過ぎた会');
  await expect(prep(page).getByText('過ぎた活動です')).toBeVisible();
  await prep(page).getByRole('checkbox', { name: '過ぎた準備' }).click();
  await expect(prep(page).getByRole('heading', { name: '準備（済み 1 / 1）' })).toBeVisible();
  await expect(list(page).getByRole('button', { name: /架空の過ぎた会/ })).not.toContainText('準備');
});

test('ほかのタブから戻ると、別の画面で足された準備が見える', async ({ page, request }) => {
  const id = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await expect(prep(page).getByText('まだ準備はありません')).toBeVisible();

  await page.getByRole('tab', { name: 'メンバー' }).click();
  await request.post(`/api/activities/${id}/tasks`, { data: { content: '裏で足された準備' } });
  await page.getByRole('tab', { name: '活動' }).click();
  await expect(prep(page).getByText('裏で足された準備')).toBeVisible();
  await expect(list(page).getByText('準備 残り 1')).toBeVisible();
});

test('活動を消すと、準備も一緒に消える。確認の文にも書いてある', async ({ page, request }) => {
  const id = await addActivityByApi(request, '架空の間違えた会', dayFromToday(5));
  await request.post(`/api/activities/${id}/tasks`, { data: { content: '消える準備' } });
  await page.goto('/');
  await expect(prep(page).getByText('消える準備')).toBeVisible();

  page.once('dialog', (d) => {
    expect(d.message()).toContain('出欠・準備・メモも一緒に消えます');
    void d.accept();
  });
  await page.getByRole('button', { name: 'この活動を消す' }).click();
  await expect(page.getByText('消しました')).toBeVisible();
  const gone = await request.get(`/api/activities/${id}/tasks`);
  expect(gone.status()).toBe(404);
});
