// 活動メモ（N-1・N-2、D-32〜D-35、#58）を、本物の画面 → API → テスト専用の DB の道で確かめる。名前・題名はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, dayFromToday, expect, resetDb, test } from './fixtures';

const NETWORK = 'サーバーにつながりませんでした';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const note = (page: Page) => page.getByRole('region', { name: '活動メモ' });

async function writeNote(request: APIRequestContext, activityId: number, fields: Record<string, string>, version?: number) {
  const res = await request.put(`/api/activities/${activityId}/note`, {
    data: { content: '', goodPoints: '', improvements: '', handover: '', ...fields, version: version ?? null },
  });
  expect(res.status()).toBe(200);
}

test('メモを書き、保存し、開き直しても残り、直し、消せる（N-1）', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await expect(note(page).getByText('メモを書く（まだ書いていません）')).toBeVisible();

  await note(page).getByText('メモを書く（まだ書いていません）').click();
  await note(page).getByLabel('当日の内容').fill('架空の本の第 3 章を読んだ');
  await note(page).getByLabel('良かった点').fill('全員が発言できた');
  await note(page).getByLabel('次回への申し送り').fill('次回は資料を先に配る');
  await note(page).getByRole('button', { name: 'メモを保存' }).click();
  await expect(note(page).getByRole('status')).toHaveText('保存しました');
  await page.screenshot({ path: 'test-results/note-saved.png', fullPage: true });

  // 開き直すと、書いてあるメモは開いた状態で出る
  await page.reload();
  await expect(note(page).getByText('メモを開く（書いてあります）')).toBeVisible();
  await expect(note(page).getByLabel('良かった点')).toHaveValue('全員が発言できた');

  // 直す
  await note(page).getByLabel('改善点').fill('時間が足りなかった');
  await note(page).getByRole('button', { name: 'メモを保存' }).click();
  await expect(note(page).getByRole('status')).toHaveText('保存しました');
  await page.reload();
  await expect(note(page).getByLabel('改善点')).toHaveValue('時間が足りなかった');

  // 消す（確認でやめると残り、承知すると消える）
  page.once('dialog', (d) => void d.dismiss());
  await note(page).getByRole('button', { name: 'メモを消す' }).click();
  await expect(note(page).getByLabel('改善点')).toHaveValue('時間が足りなかった');
  page.once('dialog', (d) => void d.accept());
  await note(page).getByRole('button', { name: 'メモを消す' }).click();
  await expect(note(page).getByRole('status')).toHaveText('消しました');
  await expect(note(page).getByText('メモを書く（まだ書いていません）')).toBeVisible();
  await expect(note(page).getByLabel('改善点')).toHaveValue('');
});

test('空白だけと 2,001 文字は、送らずに欄の近くに赤で出す（D-32）', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await note(page).getByText('メモを書く（まだ書いていません）').click();

  await note(page).getByLabel('当日の内容').fill('　 ');
  await note(page).getByRole('button', { name: 'メモを保存' }).click();
  await expect(note(page).getByText('どれか 1 つの欄に書いてください')).toBeVisible();

  await note(page).getByLabel('当日の内容').fill('');
  await note(page).getByLabel('改善点').fill('あ'.repeat(2001));
  await note(page).getByRole('button', { name: 'メモを保存' }).click();
  await expect(note(page).getByText('改善点は 2,000 文字までです')).toBeVisible();
});

test('同じ種類の前回の申し送りを、青い帯で見せる（N-2・D-34）', async ({ page, request }) => {
  const old = await addActivityByApi(request, '架空の前の読書会', dayFromToday(-14));
  await writeNote(request, old, { content: '前の会の内容', handover: '次回は質問を先に集める' });
  await addActivityByApi(request, '架空の次の読書会', dayFromToday(3));

  await page.goto('/');
  const band = page.getByRole('complementary', { name: '前回の申し送り' });
  await expect(band).toContainText('次回は質問を先に集める');
  await expect(band).toContainText('架空の前の読書会');
  await expect(band).not.toContainText('前の会の内容'); // 見せるのは申し送りだけ
  await page.screenshot({ path: 'test-results/note-previous.png', fullPage: true });
});

test('活動の種類を変えて保存すると、前回の申し送りの帯も変わる', async ({ page, request }) => {
  const old = await addActivityByApi(request, '架空の前の読書会', dayFromToday(-14));
  await writeNote(request, old, { handover: '次回は質問を先に集める' });
  await addActivityByApi(request, '架空の次の読書会', dayFromToday(3));
  await page.goto('/');
  const band = page.getByRole('complementary', { name: '前回の申し送り' });
  await expect(band).toBeVisible();

  await page.getByRole('region', { name: '活動の詳細' }).getByRole('button', { name: '編集' }).click();
  await page.getByRole('region', { name: '活動の詳細' }).getByLabel('種類').selectOption('ENGLISH');
  await page.getByRole('button', { name: '保存', exact: true }).first().click();
  await expect(band).toHaveCount(0);
});

test('2 つのタブで同じメモを直すと、後の方を断り、入力を残し、読み直すと新しくなる（D-35）', async ({ page, context, request }) => {
  const id = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await writeNote(request, id, { content: '最初の内容' });
  await page.goto('/');
  const other = await context.newPage();
  await other.goto('/');
  await expect(note(other).getByLabel('当日の内容')).toHaveValue('最初の内容');

  await note(page).getByLabel('当日の内容').fill('先のタブで直した');
  await note(page).getByRole('button', { name: 'メモを保存' }).click();
  await expect(note(page).getByRole('status')).toHaveText('保存しました');

  await note(other).getByLabel('良かった点').fill('古いタブで書いた長い文');
  await note(other).getByRole('button', { name: 'メモを保存' }).click();
  await expect(other.getByRole('alert')).toContainText('他の画面で変わりました');
  await expect(other.getByRole('alert')).toContainText('読み直すと、書いた内容は消えます');
  await expect(note(other).getByLabel('良かった点')).toHaveValue('古いタブで書いた長い文');
  await other.screenshot({ path: 'test-results/note-stale.png', fullPage: true });

  await other.getByRole('button', { name: '読み直す' }).click();
  await expect(note(other).getByLabel('当日の内容')).toHaveValue('先のタブで直した');
  await expect(note(other).getByLabel('良かった点')).toHaveValue('');
});

test('他の画面が先に新しく書いていたら、新しく書く側を断る', async ({ page, request }) => {
  const id = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await note(page).getByText('メモを書く（まだ書いていません）').click();
  await note(page).getByLabel('当日の内容').fill('後から書いた');
  await writeNote(request, id, { content: '先に書かれた' }); // 別の画面が先に作った

  await note(page).getByRole('button', { name: 'メモを保存' }).click();
  await expect(page.getByRole('alert')).toContainText('他の画面で変わりました');
  await expect(note(page).getByLabel('当日の内容')).toHaveValue('後から書いた');
});

test('書きかけがある時に別の操作をすると確かめ、やめると書きかけが残る', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await note(page).getByText('メモを書く（まだ書いていません）').click();
  await note(page).getByLabel('当日の内容').fill('まだ保存していない長い文');
  await expect(note(page).getByText('保存していない変更があります')).toBeVisible();
  await expect(note(page).getByRole('button', { name: 'メモを保存' })).toHaveClass(/warn/); // 書きかけの間、保存は橙（#111）
  await page.screenshot({ path: 'test-results/note-dirty.png', fullPage: true });

  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('button', { name: '＋ 追加' }).click();
  await expect(note(page).getByLabel('当日の内容')).toHaveValue('まだ保存していない長い文');

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: '＋ 追加' }).click();
  await expect(page.getByRole('heading', { name: '活動を追加' })).toBeVisible();
});

test('ほかのタブへ移って戻っても、書きかけは消えない', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await note(page).getByText('メモを書く（まだ書いていません）').click();
  await note(page).getByLabel('当日の内容').fill('タブを移っても残る');

  await page.getByRole('tab', { name: 'メンバー' }).click();
  await page.getByRole('tab', { name: '活動' }).click();
  await expect(note(page).getByLabel('当日の内容')).toHaveValue('タブを移っても残る');
});

test('通信が切れたら、保存できたように見せず、入力を残す', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await page.route('**/api/activities/*/note', (route) =>
    route.request().method() === 'PUT' ? route.fulfill({ status: 502, body: '' }) : route.continue(),
  );
  await note(page).getByText('メモを書く（まだ書いていません）').click();
  await note(page).getByLabel('当日の内容').fill('通信切れの時に書いたメモ');
  await note(page).getByRole('button', { name: 'メモを保存' }).click();

  await expect(page.getByRole('alert')).toContainText(NETWORK);
  await expect(note(page).getByLabel('当日の内容')).toHaveValue('通信切れの時に書いたメモ');
  await expect(note(page).getByText('保存していない変更があります')).toBeVisible();
});

test('他の画面で活動が消されていたら、保存を断り「見つかりません」と出す', async ({ page, request }) => {
  const id = await addActivityByApi(request, '架空の消される会', dayFromToday(3));
  await page.goto('/');
  await note(page).getByText('メモを書く（まだ書いていません）').click();
  await note(page).getByLabel('当日の内容').fill('書いている途中');
  const res = await request.delete(`/api/activities/${id}?version=0`);
  expect(res.status()).toBe(204);

  await note(page).getByRole('button', { name: 'メモを保存' }).click();
  await expect(page.getByRole('alert')).toContainText('見つかりません');
  await expect(note(page).getByLabel('当日の内容')).toHaveValue('書いている途中');
});
