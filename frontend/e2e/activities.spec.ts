// 活動と出欠の画面を、本物の画面 → API → テスト専用の DB の道で確かめる（要件定義書 2.3・H-1・5 章、#30）。
// 名前・題名はすべて架空。日付は「今日（日本）」からの相対。
import type { Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const list = (page: Page) => page.getByRole('region', { name: '活動の一覧' });
const detail = (page: Page) => page.getByRole('region', { name: '活動の詳細' });
const counts = (page: Page) => detail(page).getByRole('heading', { name: /^出欠:/ });

test('開くと、活動のタブで次の活動を選んだ状態になる（H-1）', async ({ page, request }) => {
  await addMemberByApi(request, '架空 一郎');
  await addActivityByApi(request, '架空の過ぎた会', dayFromToday(-1));
  await addActivityByApi(request, '架空の次の会', dayFromToday(2));

  await page.goto('/');
  await expect(page.getByRole('tab', { name: '活動' })).toHaveAttribute('aria-selected', 'true');
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の次の会');
  await expect(counts(page)).toHaveText('出欠: 出席予定 1 人／欠席 0 人（対象 1 人）');
  await page.screenshot({ path: 'test-results/activities-next.png', fullPage: true });
});

test('過ぎた活動は「参加予定」と言わず「出席」と出す（D-3）', async ({ page, request }) => {
  await addMemberByApi(request, '架空 一郎', dayFromToday(-90));
  await addActivityByApi(request, '架空の昨日の会', dayFromToday(-1));
  await page.goto('/');
  // 昨日が前の月の日（月の 1 日）は、月を戻す
  if (dayFromToday(-1).slice(0, 7) !== dayFromToday(0).slice(0, 7)) {
    await list(page).getByRole('button', { name: '前の月' }).click();
  }
  const item = list(page).getByRole('button', { name: /架空の昨日の会/ });
  await item.click();
  await expect(item).toContainText('出席 1 人');
  await expect(counts(page)).toHaveText('出欠: 出席 1 人／欠席 0 人（対象 1 人）');
  await expect(detail(page).getByRole('cell').filter({ hasText: '欠席' }).getByText('出席', { exact: true })).toBeVisible();
  await expect(detail(page).getByText('参加予定')).toHaveCount(0);
});

test('追加すると在籍の人が参加予定になり、欠席を押すと人数が変わり、戻せる', async ({ page, request }) => {
  await addMemberByApi(request, '架空 一郎');
  await addMemberByApi(request, '架空 二郎');
  const paused = await addMemberByApi(request, '架空 休止中');
  await request.put(`/api/members/${paused}/status`, { data: { status: 'PAUSED', version: 0 } });

  await page.goto('/');
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await detail(page).getByLabel('日付（必須）').fill(dayFromToday(3));
  await page.getByLabel(/^題名/).fill('架空の勉強会');
  await page.getByRole('button', { name: '追加する' }).click();
  await expect(detail(page).getByRole('status')).toHaveText('追加しました');
  await expect(counts(page)).toHaveText('出欠: 出席予定 2 人／欠席 0 人（対象 2 人）');
  await expect(detail(page).getByText('架空 休止中')).toHaveCount(0);

  await page.getByRole('button', { name: '架空 一郎 を欠席にする' }).click();
  await expect(counts(page)).toHaveText('出欠: 出席予定 1 人／欠席 1 人（対象 2 人）');
  await expect(page.getByRole('button', { name: '架空 一郎 を欠席にする' })).toHaveAttribute('aria-pressed', 'true');
  await expect(list(page).getByRole('button', { name: /架空の勉強会/ })).toContainText('欠席 1 人');
  await page.screenshot({ path: 'test-results/activities-absent.png', fullPage: true });

  await page.getByRole('button', { name: '架空 一郎 を欠席にする' }).click();
  await expect(counts(page)).toHaveText('出欠: 出席予定 2 人／欠席 0 人（対象 2 人）');
});

test('時刻の間違いは、送らずに欄の近くに赤で出す', async ({ page }) => {
  let posted = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/activities')) posted += 1;
  });
  await page.goto('/');
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await page.getByLabel(/^題名/).fill('架空の会');
  await detail(page).getByLabel('開始（15 分ごと）').fill('20:00');
  await detail(page).getByLabel('終了').fill('19:00');
  await page.getByRole('button', { name: '追加する' }).click();

  await expect(page.getByText('終了は開始より後にしてください')).toBeVisible();
  await expect(page.getByLabel(/^題名/)).toHaveValue('架空の会');
  expect(posted).toBe(0);
});

test('中止にすると出欠を変えられず、一覧に「中止」と出る。外すと戻る', async ({ page, request }) => {
  await addMemberByApi(request, '架空 一郎');
  await addActivityByApi(request, '架空の中止する会', dayFromToday(2));
  await page.goto('/');
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の中止する会');

  page.once('dialog', (d) => {
    expect(d.message()).toContain('後で外せます');
    void d.accept();
  });
  await page.getByRole('button', { name: '中止にする' }).click();
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('（中止）');
  await expect(page.getByRole('button', { name: '架空 一郎 を欠席にする' })).toBeDisabled();
  await expect(list(page).getByRole('button', { name: /架空の中止する会/ })).toContainText('中止');

  await page.getByRole('button', { name: '中止を外す' }).click();
  await expect(page.getByRole('button', { name: '架空 一郎 を欠席にする' })).toBeEnabled();
});

test('メンバーを休止すると、まだ来ていない活動の出欠から外れ、過ぎた活動には残る（A-6）', async ({ page, request }) => {
  await addMemberByApi(request, '架空 一郎');
  await addMemberByApi(request, '架空 二郎');
  await addActivityByApi(request, '架空の昨日の会', dayFromToday(-1));
  await addActivityByApi(request, '架空の次の会', dayFromToday(2));

  await page.goto('/');
  await expect(detail(page).getByText('架空 一郎')).toBeVisible();

  // メンバーのタブで休止にして、活動のタブに戻る
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await page.getByRole('region', { name: 'メンバーの一覧' }).getByRole('button', { name: /架空 一郎/ }).click();
  await page.getByRole('button', { name: '休止にする' }).click();
  await expect(page.getByRole('region', { name: 'メンバーの詳細' }).getByRole('status')).toHaveText('休止にしました');
  await page.getByRole('tab', { name: '活動' }).click();

  await expect(counts(page)).toHaveText('出欠: 出席予定 1 人／欠席 0 人（対象 1 人）');
  await expect(detail(page).getByText('架空 一郎')).toHaveCount(0);
});

test('まだ来ていない活動は確認のうえで消せ、過ぎた活動には消すボタンが無い', async ({ page, request }) => {
  await addActivityByApi(request, '架空の消す会', dayFromToday(2));
  await page.goto('/');
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の消す会');

  page.once('dialog', (d) => {
    expect(d.message()).toContain('元に戻せません');
    void d.accept();
  });
  await page.getByRole('button', { name: 'この活動を消す' }).click();
  await expect(detail(page)).toContainText('消しました');
  await expect(list(page).getByRole('button', { name: /架空の消す会/ })).toHaveCount(0);

  // 過ぎた活動（昨日）を開くと、消すボタンは無い
  const yesterday = dayFromToday(-1);
  await addActivityByApi(request, '架空の昨日の会', yesterday);
  await page.goto('/');
  if (yesterday.slice(0, 7) !== dayFromToday(0).slice(0, 7)) {
    await list(page).getByRole('button', { name: '前の月' }).click();
  }
  await list(page).getByRole('button', { name: /架空の昨日の会/ }).click();
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('（過ぎた活動）');
  await expect(page.getByRole('button', { name: 'この活動を消す' })).toHaveCount(0);
});

test('2 つのタブで同じ活動を直すと、後の方を断る', async ({ page, context, request }) => {
  await addActivityByApi(request, '架空の会', dayFromToday(2));
  await page.goto('/');
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByRole('region', { name: '活動の詳細' }).getByRole('heading', { level: 2 })).toContainText('架空の会');

  await page.getByRole('button', { name: '編集' }).click();
  await other.getByRole('button', { name: '編集' }).click(); // 先に開いておく（古い版の欄になる）
  await page.getByLabel(/^題名/).fill('架空の会（改）');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(detail(page).getByRole('status')).toHaveText('保存しました');

  await other.getByLabel(/^内容/).fill('古いタブで書いた内容');
  await other.getByRole('button', { name: '保存' }).click();
  await expect(other.getByRole('alert')).toContainText('他の画面で変わりました');
  await expect(other.getByLabel(/^内容/)).toHaveValue('古いタブで書いた内容');
});

test('他のタブで直された後に欠席を押すと、欄も新しい内容になり、古い題名で上書きしない', async ({ page, context, request }) => {
  await addMemberByApi(request, '架空 一郎');
  await addActivityByApi(request, '架空の会', dayFromToday(2));
  await page.goto('/');
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の会');

  await page.getByRole('button', { name: '編集' }).click();
  const other = await context.newPage();
  await other.goto('/');
  await other.getByRole('button', { name: '編集' }).click();
  await other.getByLabel(/^題名/).fill('架空の会（他のタブで改名）');
  await other.getByRole('button', { name: '保存' }).click();
  await expect(other.getByRole('region', { name: '活動の詳細' }).getByRole('status')).toHaveText('保存しました');

  await page.getByRole('button', { name: '架空 一郎 を欠席にする' }).click();
  await expect(counts(page)).toHaveText('出欠: 出席予定 0 人／欠席 1 人（対象 1 人）');
  await expect(page.getByLabel(/^題名/)).toHaveValue('架空の会（他のタブで改名）');
  await expect(page.getByRole('button', { name: '保存' })).toBeDisabled();
});

test('追加の途中で日付だけ変えても、別の活動を選ぶ前に確かめる', async ({ page, request }) => {
  await addActivityByApi(request, '架空の会', dayFromToday(2));
  await page.goto('/');
  await expect(detail(page).getByRole('heading', { level: 2 })).toContainText('架空の会');
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await detail(page).getByLabel('日付（必須）').fill(dayFromToday(20));

  let asked = '';
  page.once('dialog', (d) => {
    asked = d.message();
    void d.dismiss();
  });
  await list(page).getByRole('button', { name: /架空の会/ }).click();
  await expect.poll(() => asked).toContain('保存していない変更があります');
  await expect(detail(page).getByRole('heading', { level: 2 })).toHaveText('活動を追加');
  await expect(detail(page).getByLabel('日付（必須）')).toHaveValue(dayFromToday(20));
});

test('開いた直後に「追加」を押して書き始めたら、次の活動の自動の選択で消さない', async ({ page, request }) => {
  await addActivityByApi(request, '架空の次の会', dayFromToday(2));
  // 次の活動の返事を遅らせる（遅い通信のまね）
  await page.route('**/api/activities/next', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  const answered = page.waitForResponse('**/api/activities/next');
  await page.goto('/');
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await page.getByLabel(/^題名/).fill('書きかけの題名');
  await answered;
  await page.waitForTimeout(500); // 詳細の読み込みが終わるのを待つ

  await expect(detail(page).getByRole('heading', { level: 2 })).toHaveText('活動を追加');
  await expect(page.getByLabel(/^題名/)).toHaveValue('書きかけの題名');
});
