// キーボードだけの操作を確かめる（要件定義書 2.11、#127）。
// ボタンを Enter で押した後に、操作の位置（フォーカス）が画面の先頭へ戻らないことを調べる。
import type { Locator, Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';

/** いまフォーカスがある場所の名前。どこにも無ければ「なし」 */
async function focused(page: Page) {
  const target = page.locator(':focus');
  if ((await target.count()) === 0) return 'なし';
  return target.evaluate((el) => `${el.tagName} ${(el.getAttribute('aria-label') ?? el.id ?? '') || el.textContent?.slice(0, 20)}`);
}

async function press(page: Page, label: string, target: Locator) {
  await target.focus();
  await page.keyboard.press('Enter');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500); // 画面の書き換えと、戻す仕組み（150 ミリ秒）を待つ
  const now = await focused(page);
  console.log(`${label} → ${now}`);
  expect.soft(now, `${label} の後に、フォーカスが消えた`).not.toBe('なし');
}

test('マウスで押した時は、フォーカスを勝手に移さない', async ({ page, request }) => {
  await resetDb(request);
  await addMemberByApi(request, '架空 出田');
  await addActivityByApi(request, '架空の次の読書会', dayFromToday(0));
  await page.goto('/');
  await page.getByRole('button', { name: /受け取る$/ }).click();
  await expect(page.getByLabel('受け取った日')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await focused(page)).toBe('なし');
});

/** 今月の活動と出欠 1 人分を用意して、画面を開く */
async function openWithActivity(page: Page, request: Parameters<typeof resetDb>[0]) {
  await resetDb(request);
  await addMemberByApi(request, '架空 出田');
  const id = await addActivityByApi(request, '架空の次の読書会', dayFromToday(0));
  await page.goto('/');
  await expect(page.getByText('読み込み中')).toHaveCount(0);
  return id;
}

test('返事が遅くても、押せるようになってから元の入力欄に戻る', async ({ page, request }) => {
  await openWithActivity(page, request);
  await page.route('**/api/activities/*/tasks', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  const input = page.getByLabel(/^準備を足す/);
  await input.fill('会場の鍵を借りる');
  await input.click(); // 入力中にマウスで押し直しても、働くこと
  await input.press('Enter');
  await expect(page.getByText('会場の鍵を借りる')).toBeVisible();
  await expect(input).toBeFocused();
});

test('消した後は、別の記録のボタンに移さない', async ({ page, request }) => {
  const id = await openWithActivity(page, request);
  for (const content of ['会場の鍵を借りる', '資料を印刷する']) {
    await request.post(`/api/activities/${id}/tasks`, { data: { content } });
  }
  await page.reload();
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: '「会場の鍵を借りる」を消す' }).press('Enter');
  await expect(page.getByRole('button', { name: '「会場の鍵を借りる」を消す' })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await focused(page)).not.toBe('なし');
  expect(await focused(page)).not.toMatch(/^BUTTON/);
  await page.keyboard.press('Enter'); // 続けて Enter を押しても、残りの準備は消えない
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: '「資料を印刷する」を消す' })).toBeVisible();
});

test('ボタンを Enter で押した後も、フォーカスが残る', async ({ page, request }) => {
  test.setTimeout(90_000);
  await resetDb(request);
  await addMemberByApi(request, '架空 出田');
  await addMemberByApi(request, '架空 欠田'); // 出田を休止にした後も、会費の表に人が残るように
  const soon = await addActivityByApi(request, '架空の次の読書会', dayFromToday(0));
  await request.post(`/api/activities/${soon}/tasks`, { data: { content: '資料を印刷する' } });
  await request.post('/api/opening-balance', { data: { startMonth: dayFromToday(-60).slice(0, 7), amount: 50_000 } });
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number; name: string }[];
  const roomId = rooms.find((r) => r.name === '第 1 会議室')!.id;
  const reserved = await request.post('/api/reservations', {
    data: { activityId: soon, roomId, reservedOn: dayFromToday(0), startTime: '19:00', endTime: '21:00' },
  });
  expect(reserved.status()).toBe(201);
  page.on('dialog', (d) => void d.accept());
  await page.goto('/');
  await expect(page.getByText('読み込み中')).toHaveCount(0);
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();

  await press(page, '活動: 欠席', button(/を欠席にする$/));
  await press(page, '活動: 欠席を戻す', button(/を欠席にする$/));
  await press(page, '活動: 受け取る', button(/受け取る$/));
  await press(page, '活動: 受け取りをやめる', button('やめる'));
  await press(page, '活動: 準備を直す', button(/」を直す$/));
  await press(page, '活動: 準備の編集をやめる', button('やめる'));
  await press(page, '活動: 準備を消す', button(/」を消す$/));
  await press(page, '活動: ＋ 追加', button('＋ 追加'));

  await page.getByRole('tab', { name: 'メンバー' }).click();
  await press(page, 'メンバー: ＋ 追加', button('＋ 追加'));
  await press(page, 'メンバー: 一覧の行を開く', button(/架空 出田/));
  await page.getByLabel(/^名前/).filter({ visible: true }).fill('架空 出田二');
  await press(page, 'メンバー: 保存', button('保存'));
  await press(page, 'メンバー: 休止にする', button('休止にする'));

  await page.getByRole('tab', { name: '会費' }).click();
  await expect(page.getByRole('rowheader', { name: /架空 出田/ }).filter({ visible: true })).toHaveCount(0); // 読み直しを待つ
  await press(page, '会費: 受け取る', button(/受け取る/));
  await press(page, '会費: 受け取りをやめる', button('やめる'));
  await press(page, '会費: 月会費を変える', button('変える'));
  await press(page, '会費: 変えるのをやめる', button(/^(やめる|中止)$/));
  await press(page, '会費: 前の月', button('前の月'));

  await page.getByRole('tab', { name: '会場' }).click();
  // 追加の欄は最初から出ている。予約を開くと「＋ 追加」が出て、押すと消える（D-67）
  await press(page, '会場: 一覧の予約を開く', button(/第 1 会議室/));
  await press(page, '会場: ＋ 追加', button('＋ 追加'));
  await press(page, '会場: 他団体の予約に切り替える', button('他団体の予約'));
  await press(page, '会場: 次の日', button('次の日'));

  await page.getByRole('tab', { name: '収支' }).click();
  await press(page, '収支: ＋ 経費を足す', button('＋ 経費を足す'));
  await press(page, '収支: やめる', button('やめる'));
  await press(page, '収支: 初期残高を直す', button('直す'));
  await press(page, '収支: 直すのをやめる', button(/^(やめる|中止)$/));
  await press(page, '収支: 年の収支', button('年の収支（1〜12 月）'));
  await press(page, '収支: 月の収支を開く', button(/月の収支を開く/));
});
