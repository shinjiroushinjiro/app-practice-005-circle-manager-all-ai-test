// メンバーの画面を、本物の画面 → API → テスト専用の DB の道で確かめる（要件定義書 2.2・5 章、#19）。
// 名前はすべて架空。
import { expect, resetDb, test } from './fixtures';
import type { Page } from '@playwright/test';

const NETWORK = 'サーバーにつながりませんでした';

test.beforeEach(async ({ request, page }) => {
  await resetDb(request);
  await page.goto('/');
  await page.getByRole('tab', { name: 'メンバー' }).click();
});

const list = (page: Page) => page.getByRole('region', { name: 'メンバーの一覧' });
const detail = (page: Page) => page.getByRole('region', { name: 'メンバーの詳細' });

async function addMember(page: Page, name: string) {
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await page.getByLabel(/^名前/).fill(name);
  await page.getByRole('button', { name: '追加する' }).click();
  await expect(detail(page).getByRole('status')).toHaveText('追加しました');
}

test('0 人の時は案内を出し、追加すると一覧に出る', async ({ page }) => {
  await expect(detail(page)).toContainText('メンバーはまだいません');
  await detail(page).getByRole('button', { name: '＋ メンバーを追加' }).click();
  await page.getByLabel(/^名前/).fill('  架空 一郎  ');
  await page.getByRole('button', { name: '追加する' }).click();

  await expect(detail(page).getByRole('heading', { name: '架空 一郎' })).toBeVisible();
  await expect(list(page).getByRole('button', { name: /架空 一郎\s*在籍/ })).toBeVisible();
  // 私（AI）が見た目を確かめるための写真（Git には載らない場所）
  await page.screenshot({ path: 'test-results/members-added.png', fullPage: true });
});

test('入力の間違いは、送らずに欄の近くに赤で出す', async ({ page }) => {
  let posted = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/members')) posted += 1;
  });
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await page.getByLabel(/^名前/).fill('   ');
  await page.getByLabel(/^メモ/).fill('空白だけの名前');
  await page.getByRole('button', { name: '追加する' }).click();

  await expect(page.getByText('名前を入れてください')).toBeVisible();
  await expect(page.getByLabel(/^名前/)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel(/^メモ/)).toHaveValue('空白だけの名前'); // 入力は残る
  expect(posted).toBe(0);
  await page.screenshot({ path: 'test-results/members-invalid.png', fullPage: true });
});

test('保存ボタンを 2 度押しても、1 人だけ追加される', async ({ page, request }) => {
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await page.getByLabel(/^名前/).fill('架空 二度');
  await page.getByRole('button', { name: '追加する' }).dblclick();
  await expect(detail(page).getByRole('status')).toHaveText('追加しました');

  const all = (await (await request.get('/api/members')).json()) as unknown[];
  expect(all).toHaveLength(1);
});

test('2 つのタブで同じ人を直すと、後の方を断り、入力は残す', async ({ page, context }) => {
  await addMember(page, '架空 三郎');
  const other = await context.newPage();
  await other.goto('/');
  await other.getByRole('tab', { name: 'メンバー' }).click();
  await list(other).getByRole('button', { name: /架空 三郎/ }).click();

  // 先のタブで名前を直して保存
  await page.getByLabel(/^名前/).fill('架空 三郎（改）');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(detail(page).getByRole('status')).toHaveText('保存しました');

  // 開きっぱなしの古いタブでメモを直して保存 → 断られる
  await other.getByLabel(/^メモ/).fill('古いタブで書いたメモ');
  await other.getByRole('button', { name: '保存' }).click();
  await expect(other.getByRole('alert')).toContainText('他の画面で変わりました');
  await expect(other.getByLabel(/^メモ/)).toHaveValue('古いタブで書いたメモ');
  await other.screenshot({ path: 'test-results/members-stale.png', fullPage: true });

  // 読み直すと、新しい名前になる
  await other.getByRole('button', { name: '読み直す' }).click();
  await expect(other.getByLabel(/^名前/)).toHaveValue('架空 三郎（改）');
  await expect(other.getByRole('alert')).toHaveCount(0);
});

test('在籍 ⇔ 休止は行き来でき、退会は確認のうえで戻せない', async ({ page }) => {
  await addMember(page, '架空 四郎');
  await page.getByRole('button', { name: '休止にする' }).click();
  const row = list(page).getByRole('button', { name: /架空 四郎\s*休止/ });
  await expect(row).toBeVisible();
  await expect(row).toHaveClass(/paused/); // 休止の行は黄色（添削 A6）
  await page.screenshot({ path: 'test-results/members-paused.png', fullPage: true });
  await page.getByRole('button', { name: '在籍に戻す' }).click();
  const back = list(page).getByRole('button', { name: /架空 四郎\s*在籍/ });
  await expect(back).toBeVisible();
  await expect(back).not.toHaveClass(/paused/);

  // 確認で「キャンセル」なら変わらない
  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('button', { name: '退会にする' }).click();
  await expect(detail(page).getByRole('heading', { name: '状態: 在籍' })).toBeVisible();

  page.once('dialog', (d) => {
    expect(d.message()).toContain('元に戻せません');
    void d.accept();
  });
  await page.getByRole('button', { name: '退会にする' }).click();
  await expect(detail(page).getByRole('heading', { name: '状態: 退会' })).toBeVisible();
  await expect(detail(page)).toContainText('退会した人は戻せません');
  await expect(page.getByRole('button', { name: '在籍に戻す' })).toHaveCount(0);

  // 一覧からは隠れ、「退会した人も見せる」で出る
  await expect(list(page).getByRole('button', { name: /架空 四郎/ })).toHaveCount(0);
  await list(page).getByLabel('退会した人も見せる').check();
  await expect(list(page).getByRole('button', { name: /架空 四郎\s*退会/ })).toBeVisible();
});

test('保存の途中で「退会した人も見せる」を変えても、一覧とチェックが食い違わない', async ({ page, request }) => {
  // レビューの指摘: 保存の後の読み直しが、古いチェックの値で一覧を上書きしていた
  const left = await (await request.post('/api/members', { data: { name: '架空 退会済み', joinedOn: '2026-04-01' } })).json();
  await request.put(`/api/members/${left.id}/status`, { data: { status: 'LEFT', version: 0 } });
  await addMember(page, '架空 在籍中');

  // 保存の応答を遅らせ、その間にチェックを入れる
  await page.route('**/api/members/*', async (route) => {
    if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await page.getByLabel(/^メモ/).fill('保存の途中');
  await page.getByRole('button', { name: '保存' }).click();
  await list(page).getByLabel('退会した人も見せる').check();
  await expect(detail(page).getByRole('status')).toHaveText('保存しました');

  await expect(list(page).getByLabel('退会した人も見せる')).toBeChecked();
  await expect(list(page).getByRole('button', { name: /架空 退会済み\s*退会/ })).toBeVisible();
});

test('通信が切れたら、保存できたように見せず、入力を残す', async ({ page }) => {
  await addMember(page, '架空 五郎');
  // API が止まった時と同じ応答（中継の 502・中身なし）にする
  await page.route('**/api/members/*', (route) => route.fulfill({ status: 502, body: '' }));
  await page.getByLabel(/^メモ/).fill('通信切れの時に書いたメモ');
  await page.getByRole('button', { name: '保存' }).click();

  await expect(page.getByRole('alert')).toContainText(NETWORK);
  await expect(page.getByLabel(/^メモ/)).toHaveValue('通信切れの時に書いたメモ');
  await expect(page.getByText('保存していない変更があります')).toBeVisible();
  await expect(page.getByRole('button', { name: '保存' })).toHaveClass(/warn/); // 書きかけの間、保存ボタンは橙（添削 A4）
  await page.screenshot({ path: 'test-results/members-network.png', fullPage: true });
});

test('保存していない変更があるまま別の人を選ぶと、確かめる', async ({ page }) => {
  await addMember(page, '架空 六郎');
  await addMember(page, '架空 七郎');
  await page.getByLabel(/^メモ/).fill('まだ保存していない');

  page.once('dialog', (d) => void d.dismiss());
  await list(page).getByRole('button', { name: /架空 六郎/ }).click();
  await expect(detail(page).getByRole('heading', { name: '架空 七郎' })).toBeVisible();
  await expect(page.getByLabel(/^メモ/)).toHaveValue('まだ保存していない');
});

test('登録の間違いは、確認のうえで消せる', async ({ page }) => {
  await addMember(page, '架空 八郎');
  page.once('dialog', (d) => {
    expect(d.message()).toContain('元に戻せません');
    void d.accept();
  });
  await page.getByRole('button', { name: 'この登録を消す' }).click();
  await expect(detail(page)).toContainText('消しました');
  await expect(list(page).getByRole('button', { name: /架空 八郎/ })).toHaveCount(0);
});

test('127.0.0.1 以外にはつながらない（安全の決まり）', async ({ page }) => {
  // CORS でも失敗はするので、「守り（fixtures.ts）が止めた」ことを理由の文で確かめる
  const failed = page.waitForEvent('requestfailed', (r) => r.url().startsWith('https://example.com/'));
  await page.evaluate(() => fetch('https://example.com/').catch(() => undefined));
  expect((await failed).failure()?.errorText).toContain('ERR_BLOCKED_BY_CLIENT');
});
