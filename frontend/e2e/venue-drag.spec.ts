// 会場予約 その 5（A5・B4。#115）: 空きの表をなぞって（ドラッグ・キーボード）時間を選ぶ・日付の移動・重なりを途中で見せる。
// 本物の画面 → API → テスト専用の DB の道で確かめる。団体名・題名はすべて架空。
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { addActivityByApi, dayFromToday, expect, resetDb, showAddPanel, test } from './fixtures';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const list = (page: Page) => page.getByRole('region', { name: '予約の一覧' });
const detail = (page: Page) => page.getByRole('region', { name: '予約の詳細' });
const table = (page: Page) => page.getByTestId('day-table');
const guide = (page: Page) => page.getByTestId('day-guide');
const room1 = (page: Page) => table(page).getByRole('group', { name: /第 1 会議室の時間を選ぶ/ });
const openVenue = (page: Page) => page.getByRole('tab', { name: '会場' }).click();

async function roomId(request: APIRequestContext, name: string): Promise<number> {
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number; name: string }[];
  const room = rooms.find((r) => r.name === name);
  if (!room) throw new Error(`部屋が無い: ${name}`);
  return room.id;
}

async function otherByApi(request: APIRequestContext, room: number, day: string, start: string, end: string, label: string) {
  const res = await request.post('/api/other-reservations', { data: { roomId: room, reservedOn: day, startTime: start, endTime: end, label } });
  expect(res.status()).toBe(201);
}

async function startNew(page: Page, activity: RegExp) {
  await showAddPanel(page);
  await expect(detail(page).getByLabel('活動（必須）').locator('option', { hasText: activity }).first()).toBeAttached();
  const options = await detail(page).getByLabel('活動（必須）').locator('option').allTextContents();
  await detail(page).getByLabel('活動（必須）').selectOption({ label: options.find((o) => activity.test(o)) ?? '' });
}

/** 表の上の位置（時刻の分）を、画面の座標にする。表は 8:00〜22:00。ますの真ん中を指す */
async function pointAt(track: Locator, minutes: number) {
  const box = await track.boundingBox();
  if (!box) throw new Error('表が見えない');
  return { x: box.x + (box.width * (minutes + 7 - 8 * 60)) / 840, y: box.y + box.height / 2 };
}

async function dragTo(page: Page, track: Locator, from: number, to: number, release = true) {
  await track.scrollIntoViewIfNeeded(); // 表が画面の下にある時は、人と同じようにスクロールしてからなぞる
  const a = await pointAt(track, from);
  const b = await pointAt(track, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, b.y, { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 5 });
  if (release) await page.mouse.up();
}

const at = (h: number, m = 0) => h * 60 + m;

test('表の上をなぞると、上の入力欄に部屋・日付・開始・終了が入る。保存はボタンを押した時（A5）', async ({ page, request }) => {
  const day = dayFromToday(3);
  await addActivityByApi(request, '架空の読書会', day);
  await page.goto('/');
  await openVenue(page);
  await startNew(page, /架空の読書会/);

  await dragTo(page, room1(page), at(10), at(11, 30));
  await expect(detail(page).getByLabel('部屋（必須）')).toHaveValue(String(await roomId(request, '第 1 会議室')));
  await expect(detail(page).getByLabel('日付（必須）')).toHaveValue(day);
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('10:00');
  await expect(detail(page).getByLabel('終了')).toHaveValue('11:45'); // 最後に指したますの終わりまで
  await expect(guide(page)).toContainText('10:00〜11:45 を、上の入力欄に入れました');
  await expect(page.getByTestId('day-pick')).toHaveCount(0); // 離した後に、帯（08:00 の目印など）を残さない
  // 入れただけ。保存はまだ（保存していない変更の表示が出る）
  await expect(detail(page).getByText('保存していない変更があります')).toBeVisible();
  await expect(list(page).getByText('この月の予約・利用不可日はありません')).toBeVisible();

  // 右から左へなぞっても同じ
  await dragTo(page, room1(page), at(13, 30), at(12));
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('12:00');
  await expect(detail(page).getByLabel('終了')).toHaveValue('13:45');

  await detail(page).getByRole('button', { name: '追加する' }).click();
  await expect(detail(page).getByRole('status').filter({ hasText: '保存しました' })).toBeVisible();
});

test('なぞっている途中から、重なる所を赤で知らせ、重なる所へは広げない。重なる所からは始められない（A5）', async ({ page, request }) => {
  const day = dayFromToday(3);
  await addActivityByApi(request, '架空の読書会', day);
  await otherByApi(request, await roomId(request, '第 1 会議室'), day, '12:00', '14:00', '架空の囲碁クラブ');
  await page.goto('/');
  await openVenue(page);
  await startNew(page, /架空の読書会/);

  // 10:00 から 13:00 まで広げようとする → 12:00 の手前で止まり、理由が出る
  await dragTo(page, room1(page), at(10), at(13), false);
  await expect(guide(page)).toContainText('他団体 12:00〜14:00 と重なるので、ここまでです');
  await expect(page.getByTestId('day-pick')).toHaveClass(/bad/);
  await expect(page.getByTestId('day-pick')).toContainText('10:00〜12:00');
  await page.screenshot({ path: 'test-results/venue-drag-overlap.png', fullPage: true });
  await page.mouse.up();
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('10:00');
  await expect(detail(page).getByLabel('終了')).toHaveValue('12:00');
  await expect(page.getByText('他団体の予約と重なっています')).toHaveCount(0); // 重ならないので警告も出ない

  // 他団体の予約の上からは、なぞり始められない（帯は行の高さいっぱいで、押すとその予約を開くボタン。書きかけがあるので確かめが出て、やめる）
  page.once('dialog', (d) => void d.dismiss());
  await dragTo(page, room1(page), at(12, 30), at(13));
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('10:00'); // 変わらない
});

test('キーボードだけで、← → と Enter で開始と終了を決められる。重なる所へは進めない（A5）', async ({ page, request }) => {
  const day = dayFromToday(3);
  await addActivityByApi(request, '架空の読書会', day);
  await otherByApi(request, await roomId(request, '第 1 会議室'), day, '11:00', '12:00', '架空の囲碁クラブ');
  await page.goto('/');
  await openVenue(page);
  await startNew(page, /架空の読書会/);

  await room1(page).focus();
  await expect(guide(page)).toContainText('08:00 にいます');
  await page.keyboard.press('Shift+ArrowRight'); // 1 時間ずつ
  await page.keyboard.press('Shift+ArrowRight'); // 10:00
  await expect(guide(page)).toContainText('10:00 にいます');
  await page.keyboard.press('Enter'); // 開始
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight'); // 10:30 のます
  await expect(guide(page)).toContainText('10:00〜10:45 を選んでいます');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight'); // 11:00 のますは、他団体と重なる
  await expect(guide(page)).toContainText('他団体 11:00〜12:00 と重なるので、ここまでです');
  await page.keyboard.press('Enter'); // 決める。10:45 のます（〜11:00）までは、ぴったり接するだけなので入る
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('10:00');
  await expect(detail(page).getByLabel('終了')).toHaveValue('11:00');
  await expect(guide(page)).toContainText('を、上の入力欄に入れました');
});

test('なぞれる間も、表の中の予約ボタンは、キーボードの Enter で開ける。重なりに入って戻ると赤が消える（A5）', async ({ page, request }) => {
  const day = dayFromToday(3);
  await otherByApi(request, await roomId(request, '第 1 会議室'), day, '12:00', '14:00', '架空の囲碁クラブ');
  await page.goto('/');
  await openVenue(page);
  await table(page).getByLabel('日付').fill(day);

  // 重なりに入って、元のますに戻る → 赤の知らせは消える
  await dragTo(page, room1(page), at(10), at(10), false);
  const a = await pointAt(room1(page), at(10, 30));
  const b = await pointAt(room1(page), at(12, 30));
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await expect(guide(page)).toContainText('ここまでです');
  await page.mouse.move(a.x, a.y, { steps: 4 });
  await page.mouse.move((await pointAt(room1(page), at(10))).x, a.y, { steps: 3 });
  await expect(guide(page)).not.toContainText('ここまでです');
  await page.mouse.up();

  // 予約ボタンに移り、Enter で開く（表のキー操作に取られない）。書きかけがあるので、移る前の確かめに「移る」と答える
  page.once('dialog', (d) => void d.accept());
  await table(page).getByRole('button', { name: /他団体 12:00〜14:00/ }).focus();
  await page.keyboard.press('Enter');
  await expect(detail(page).getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();
});

test('日付は「前の日」「次の日」「今日」で動かせる（A5）', async ({ page }) => {
  // 22 時を過ぎると最初の表が明日になるので、昼の時刻にそろえる（D-71）
  await page.clock.setFixedTime(new Date(`${dayFromToday(0)}T12:00:00+09:00`));
  await page.goto('/');
  await openVenue(page);
  const date = table(page).getByLabel('日付');
  await expect(date).toHaveValue(dayFromToday(0));
  await table(page).getByRole('button', { name: '次の日' }).click();
  await expect(date).toHaveValue(dayFromToday(1));
  await table(page).getByRole('button', { name: '次の日' }).click();
  await table(page).getByRole('button', { name: '前の日' }).click();
  await expect(date).toHaveValue(dayFromToday(1));
  await table(page).getByRole('button', { name: '今日' }).click();
  await expect(date).toHaveValue(dayFromToday(0));
  // なぞれない欄（利用不可日）では、理由を文で知らせる
  await detail(page).getByRole('button', { name: '施設の利用不可日', exact: true }).click();
  await expect(guide(page)).toContainText('追加する（または開く）と、この表の空いている所をなぞって');
  await expect(table(page).getByRole('group', { name: /時間を選ぶ/ })).toHaveCount(0);
});

test('予約を開いている時になぞると、その予約は変えずに新しい予約の追加へ切り替わる。他団体の欄でもなぞれる（A5・D-73）', async ({ page, request }) => {
  const day = dayFromToday(3);
  const a = await addActivityByApi(request, '架空の読書会', day);
  const room = await roomId(request, '第 1 会議室');
  const res = await request.post('/api/reservations', { data: { activityId: a, roomId: room, reservedOn: day, startTime: '19:00', endTime: '21:00' } });
  expect(res.status()).toBe(201);
  await page.goto('/');
  await openVenue(page);

  await list(page).getByRole('button', { name: /第 1 会議室/ }).click();
  await expect(guide(page)).toContainText('新しい予約の追加に切り替わり');
  // 書きかけがあって確かめの窓でやめると、そのまま。「入れました」とは言わない
  await detail(page).getByLabel('開始（15 分ごと）').fill('18:30');
  page.once('dialog', (d) => void d.dismiss());
  await dragTo(page, room1(page), at(10), at(11));
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('18:30');
  await expect(guide(page)).not.toContainText('入れました');
  await detail(page).getByLabel('開始（15 分ごと）').fill('19:00');
  await dragTo(page, room1(page), at(10), at(11));
  await expect(detail(page).getByRole('heading', { name: '予約を追加' })).toBeVisible();
  await expect(detail(page).getByLabel('日付（必須）')).toHaveValue(day);
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('10:00');
  await expect(detail(page).getByLabel('終了')).toHaveValue('11:15');
  await expect(list(page).getByRole('button', { name: /第 1 会議室/ })).toContainText('申請中'); // 元の予約は変わらない
  // なぞった時間は、後から活動を選んでも、活動の時刻で上書きされない
  await addActivityByApi(request, '架空の英会話の会', day);
  await page.getByRole('tab', { name: '活動' }).click();
  await openVenue(page);
  await startNew(page, /架空の英会話の会/);
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('10:00');

  // 他団体の予約を追加する欄（書きかけがあるので、移る前の確かめに「移る」と答える）
  page.once('dialog', (d) => void d.accept());
  await detail(page).getByRole('button', { name: '他団体の予約', exact: true }).click();
  await dragTo(page, room1(page), at(9), at(10));
  await expect(detail(page).getByLabel('部屋（必須）')).toHaveValue(String(room));
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('09:00');
  await expect(detail(page).getByLabel('終了')).toHaveValue('10:15');
  await page.screenshot({ path: 'test-results/venue-drag-other.png', fullPage: true });
});
