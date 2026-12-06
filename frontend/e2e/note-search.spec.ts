// メモを探す（N-3、D-36〜D-38、#60）を、本物の画面 → API → テスト専用の DB の道で確かめる。名前・題名はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, dayFromToday, expect, resetDb, test } from './fixtures';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const box = (page: Page) => page.getByRole('region', { name: '過去のメモを探す' });

async function writeNote(request: APIRequestContext, activityId: number, fields: Record<string, string>) {
  const res = await request.put(`/api/activities/${activityId}/note`, {
    data: { content: '', goodPoints: '', improvements: '', handover: '', ...fields, version: null },
  });
  expect(res.status()).toBe(200);
}

async function search(page: Page, q: string, category?: string) {
  await box(page).getByLabel(/^言葉/).fill(q);
  if (category) await box(page).getByLabel('種類').selectOption(category);
  await box(page).getByRole('button', { name: '探す' }).click();
}

test('言葉で探すと、一致した欄の名前と前後の文が出て、押すとその活動が開く', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の古い読書会', dayFromToday(-40)); // 別の月
  await writeNote(request, a, { handover: '次回は資料を先に配る' });
  const b = await addActivityByApi(request, '架空の別の会', dayFromToday(-3));
  await writeNote(request, b, { content: '関係のない内容' });
  await page.goto('/');

  await search(page, '資料');
  const hit = box(page).getByRole('button', { name: /架空の古い読書会/ });
  await expect(hit).toContainText('次回への申し送り: 次回は資料を先に配る');
  await expect(box(page).getByRole('button', { name: /架空の別の会/ })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/note-search.png', fullPage: true });

  await hit.click();
  await expect(page.getByRole('region', { name: '活動の詳細' })).toContainText('架空の古い読書会');
  await expect(page.getByRole('region', { name: '活動メモ' }).getByLabel('次回への申し送り')).toHaveValue(
    '次回は資料を先に配る',
  );
});

test('種類で絞れる。当たらなければ「見つかりませんでした」', async ({ page, request }) => {
  const r = await addActivityByApi(request, '架空の読書会', dayFromToday(-3));
  await writeNote(request, r, { content: '質問を集める' });
  await page.goto('/');

  await search(page, '質問', 'ENGLISH');
  await expect(box(page).getByText('見つかりませんでした')).toBeVisible();
  await box(page).getByLabel('種類').selectOption('READING');
  await box(page).getByRole('button', { name: '探す' }).click();
  await expect(box(page).getByRole('button', { name: /架空の読書会/ })).toBeVisible();
});

test('言葉が 6 個、または 101 文字だと、送らずに欄の近くに出す', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(-3));
  await page.goto('/');
  await search(page, 'a b c d e f');
  await expect(box(page).getByText('言葉は 5 個までです')).toBeVisible();
  await search(page, 'あ'.repeat(101));
  await expect(box(page).getByText('探す言葉は全部で 100 文字までです')).toBeVisible();
});

test('結果を出した後に消された活動を押すと、「見つかりません」と出る', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の消される会', dayFromToday(3)); // 過ぎた活動は消せない
  await writeNote(request, a, { content: '探す言葉' });
  await addActivityByApi(request, '架空の残る会', dayFromToday(4));
  await page.goto('/');
  await search(page, '探す言葉');
  await expect(box(page).getByRole('button', { name: /架空の消される会/ })).toBeVisible();

  const res = await request.delete(`/api/activities/${a}?version=0`);
  expect(res.status()).toBe(204);
  await box(page).getByRole('button', { name: /架空の消される会/ }).click();
  // 開いていた詳細・準備・メモの欄も、それぞれ同じ断りを出すので、1 つ以上あれば足りる
  await expect(page.getByRole('alert').filter({ hasText: '見つかりません' }).first()).toBeVisible();
  await expect(page.getByText('活動が見つかりません（消された可能性があります）').first()).toBeVisible();
});

test('通信が切れたら、古い結果を残さずに知らせる', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(-3));
  await writeNote(request, a, { content: '質問を集める' });
  await page.goto('/');
  await search(page, '質問');
  await expect(box(page).getByRole('button', { name: /架空の読書会/ })).toBeVisible();

  await page.route('**/api/notes/search*', (route) => route.fulfill({ status: 502, body: '' }));
  await search(page, '質問');
  await expect(box(page).getByRole('alert')).toContainText('サーバーにつながりませんでした');
  await expect(box(page).getByRole('button', { name: /架空の読書会/ })).toHaveCount(0);
});

test('遅れて届いた古い探し方の結果は、新しい結果を上書きしない', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(-3));
  await writeNote(request, a, { content: 'あいう' });
  const b = await addActivityByApi(request, '架空の英会話', dayFromToday(-2));
  await writeNote(request, b, { content: 'かきく' });
  await page.goto('/');

  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let first = true;
  await page.route('**/api/notes/search*', async (route) => {
    if (first) {
      first = false;
      await gate; // 1 回目の返事を止めておく
    }
    await route.continue();
  });
  await search(page, 'あいう'); // 返事が遅れる
  await expect(box(page).getByText('探しています…')).toBeVisible();
  await search(page, 'かきく'); // 後の探し方は先に届く
  await expect(box(page).getByRole('button', { name: /架空の英会話/ })).toBeVisible();
  release();
  await page.waitForTimeout(300);
  await expect(box(page).getByRole('button', { name: /架空の英会話/ })).toBeVisible();
  await expect(box(page).getByRole('button', { name: /架空の読書会/ })).toHaveCount(0);
});

test('書きかけのメモがある時に結果を押すと確かめ、やめると書きかけが残る', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の古い会', dayFromToday(-3));
  await writeNote(request, a, { content: '探す言葉' });
  await addActivityByApi(request, '架空の今の会', dayFromToday(3));
  await page.goto('/');
  const notes = page.getByRole('region', { name: '活動メモ' });
  await notes.getByText('メモを書く（まだ書いていません）').click();
  await notes.getByLabel('当日の内容').fill('まだ保存していない長い文');

  await search(page, '探す言葉');
  page.once('dialog', (d) => void d.dismiss());
  await box(page).getByRole('button', { name: /架空の古い会/ }).click();
  await expect(notes.getByLabel('当日の内容')).toHaveValue('まだ保存していない長い文');

  page.once('dialog', (d) => void d.accept());
  await box(page).getByRole('button', { name: /架空の古い会/ }).click();
  await expect(page.getByRole('region', { name: '活動の詳細' })).toContainText('架空の古い会');
});
