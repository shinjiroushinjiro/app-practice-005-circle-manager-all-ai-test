// 会場のタブで、送った返事が遅い間に別の欄へ移る場面（#145）。返事が届いても画面を戻さず、書いた内容を消さない。名前・題名はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, createReservationByApi, dayFromToday,expect, hold, resetDb, showAddPanel, test } from './fixtures';

test.beforeEach(async ({ request, page }) => {
  await resetDb(request);
  page.on('dialog', (d) => void d.accept()); // 「捨てて移りますか」「消します」は、すべて進める
});

const list = (page: Page) => page.getByRole('region', { name: '予約の一覧' });
const detail = (page: Page) => page.getByRole('region', { name: '予約の詳細' });
const kind = (page: Page, name: string) => detail(page).getByRole('button', { name, exact: true });
const heading = (page: Page, name: string | RegExp) => detail(page).getByRole('heading', { name });

const OTHERS = /\/api\/other-reservations(\/\d+)?(\?[^/]*)?$/;
const CLOSED = /\/api\/closed-days(\?[^/]*)?$/;
const OWN = /\/api\/reservations$/;
const STATUS = /\/api\/reservations\/\d+\/status$/;
const ACTIVITY_RESERVATIONS = /\/api\/activities\/\d+\/reservations$/;

async function open(page: Page) {
  await page.goto('/');
  await page.getByRole('tab', { name: '会場' }).click();
  // 記録は明日の日付（当日は予約できない。D-72）。月末は、明日のある次の月を開く
  if (dayFromToday(1).slice(0, 7) !== dayFromToday(0).slice(0, 7)) {
    await list(page).getByRole('button', { name: '次の月' }).click();
  }
}

async function otherByApi(request: APIRequestContext, label: string) {
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number }[];
  const res = await request.post('/api/other-reservations', {
    data: { roomId: rooms[0]!.id, reservedOn: dayFromToday(1), startTime: '09:00', endTime: '11:00', label },
  });
  expect(res.status()).toBe(201);
}

async function fillOther(page: Page, label: string) {
  await showAddPanel(page);
  await kind(page, '他団体の予約').click();
  await detail(page).getByLabel('部屋（必須）').selectOption({ index: 2 });
  await detail(page).getByLabel('日付（必須）').fill(dayFromToday(1));
  await detail(page).getByLabel('開始（15 分ごと）').fill('13:00');
  await detail(page).getByLabel('終了').fill('15:00');
  await detail(page).getByLabel(/^団体名・メモ/).fill(label);
}

async function fillOwn(page: Page) {
  await showAddPanel(page);
  await detail(page).getByLabel('活動（必須）').selectOption({ index: 1 });
  await detail(page).getByLabel('部屋（必須）').selectOption({ index: 2 });
}

for (const [name, status] of [['成功', undefined], ['失敗', 502]] as const) {
  test(`「会場のタブで開く」の返事が遅い間に書き始めると、書いた内容は残る（${name}・#160）`, async ({ page, request }) => {
    await addActivityByApi(request, '架空の読書会', dayFromToday(1));
    await page.goto('/');
    const venueBox = page.getByRole('region', { name: /^会場/ });
    await venueBox.locator('summary').click();
    await expect(venueBox.getByText('この活動の予約は、会場のタブで追加します。')).toBeVisible(); // 箱の読み込みは先に済ませる
    const reply = await hold(page, ACTIVITY_RESERVATIONS, 'GET', status);
    await venueBox.getByRole('button', { name: '会場のタブで開く' }).click();
    await reply.sent;
    await detail(page).getByLabel('日付（必須）').fill(dayFromToday(2));
    const answered = page.waitForResponse(ACTIVITY_RESERVATIONS);
    reply.release();
    await answered;
    await page.waitForTimeout(500); // 返事の後の処理が終わるのを待つ（消える方の不具合を見逃さない）

    await expect(detail(page).getByLabel('日付（必須）')).toHaveValue(dayFromToday(2));
    await expect(detail(page).getByLabel('活動（必須）')).toHaveValue('');
  });
}

test('「読み直す」の返事の前に別の欄へ移って書くと、失敗しても書いた内容は残る（#160）', async ({ page, request }) => {
  await otherByApi(request, '架空の将棋クラブ');
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(1));
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number }[];
  const input = { roomId: rooms[1]!.id, reservedOn: dayFromToday(1), startTime: '19:00', endTime: '21:00' };
  const reservation = await createReservationByApi(request, { activityId: a, ...input });
  await open(page);
  await list(page).getByRole('button', { name: /架空の読書会/ }).click();
  // 別の画面で先に直された → 保存が断られ、「読み直す」が出る
  const changed = await request.put(`/api/reservations/${reservation.id}`, { data: { ...input, endTime: '20:00', version: reservation.version } });
  expect(changed.status()).toBe(200);
  await detail(page).getByLabel('開始（15 分ごと）').fill('18:00');
  await detail(page).getByRole('button', { name: '保存', exact: true }).click();
  const reload = await hold(page, ACTIVITY_RESERVATIONS, 'GET', 502);
  await detail(page).getByRole('button', { name: '読み直す' }).click();
  await reload.sent;
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await kind(page, '他団体の予約').click();
  await detail(page).getByLabel(/^団体名・メモ/).fill('架空の書きかけ');
  const answered = page.waitForResponse(ACTIVITY_RESERVATIONS);
  reload.release();
  await answered;
  await page.waitForTimeout(500);

  await expect(detail(page).getByLabel(/^団体名・メモ/)).toHaveValue('架空の書きかけ');
});

for (const [name, status] of [['成功', undefined], ['失敗', 502]] as const) {
  test(`他団体の予約の追加の返事が遅い間に利用不可日へ移ると、書いた理由は残る（${name}）`, async ({ page }) => {
    await open(page);
    const reply = await hold(page, OTHERS, 'POST', status);
    await fillOther(page, '架空の囲碁クラブ');
    await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
    await reply.sent;
    await kind(page, '施設の利用不可日').click();
    await detail(page).getByLabel(/^理由/).fill('架空の点検');
    reply.release();

    if (status) await expect(page.getByRole('alert')).toContainText('できたかどうか分かりません');
    else await expect(list(page).getByRole('button', { name: /架空の囲碁クラブ/ })).toBeVisible();
    await expect(kind(page, '施設の利用不可日')).toHaveAttribute('aria-pressed', 'true');
    await expect(detail(page).getByLabel(/^理由/)).toHaveValue('架空の点検');
  });

  test(`自分たちの予約の追加の返事が遅い間に他の記録を開くと、その画面のまま（${name}）`, async ({ page, request }) => {
    await addActivityByApi(request, '架空の読書会', dayFromToday(1));
    await otherByApi(request, '架空の将棋クラブ');
    await open(page);
    const reply = await hold(page, OWN, 'POST', status);
    await fillOwn(page);
    await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
    await reply.sent;
    await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
    await detail(page).getByLabel(/^団体名・メモ/).fill('架空の将棋クラブ（直し中）');
    reply.release();

    if (status) await expect(page.getByRole('alert')).toContainText('できたかどうか分かりません');
    else await expect(list(page).getByRole('button', { name: /架空の読書会/ })).toBeVisible();
    await expect(heading(page, '他団体の予約の記録')).toBeVisible();
    await expect(detail(page).getByLabel(/^団体名・メモ/)).toHaveValue('架空の将棋クラブ（直し中）');
  });
}

test('利用不可日の追加の返事が遅い間に他団体の予約へ移ると、書いた内容は残る', async ({ page }) => {
  await open(page);
  const reply = await hold(page, CLOSED, 'POST');
  await kind(page, '施設の利用不可日').click();
  await detail(page).getByLabel('日付（必須）').fill(dayFromToday(1));
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await reply.sent;
  await kind(page, '他団体の予約').click();
  await detail(page).getByLabel(/^団体名・メモ/).fill('架空の囲碁クラブ');
  reply.release();

  await expect(list(page).getByRole('button', { name: /利用不可/ })).toBeVisible();
  await expect(kind(page, '他団体の予約')).toHaveAttribute('aria-pressed', 'true');
  await expect(detail(page).getByLabel(/^団体名・メモ/)).toHaveValue('架空の囲碁クラブ');
});

test('他団体の予約を消す返事が遅い間に別の記録を開くと、その画面のまま', async ({ page, request }) => {
  await otherByApi(request, '架空の将棋クラブ');
  await addActivityByApi(request, '架空の読書会', dayFromToday(1));
  await open(page);
  await fillOwn(page);
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await expect(heading(page, /架空の読書会の予約/)).toBeVisible();

  const reply = await hold(page, OTHERS, 'DELETE');
  await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
  await detail(page).getByRole('button', { name: 'この記録を消す' }).click();
  await reply.sent;
  await list(page).getByRole('button', { name: /架空の読書会/ }).click();
  reply.release();

  await expect(list(page).getByRole('button', { name: /架空の将棋クラブ/ })).toHaveCount(0);
  await expect(heading(page, /架空の読書会の予約/)).toBeVisible();
});

/** 他団体の記録を 1 つ置き、画面から自分たちの予約（申請中）を 1 つ作って開いた状態にする */
async function openedOwn(page: Page, request: APIRequestContext) {
  await otherByApi(request, '架空の将棋クラブ');
  await addActivityByApi(request, '架空の読書会', dayFromToday(1));
  await open(page);
  await fillOwn(page);
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await expect(heading(page, /架空の読書会の予約/)).toBeVisible();
}

test('状態を変える返事が遅い間に同じ記録を開き直すと、返事の内容に新しくなる', async ({ page, request }) => {
  await openedOwn(page, request);
  const reply = await hold(page, STATUS, 'PUT');
  await detail(page).getByRole('button', { name: '確定にする' }).click();
  await reply.sent;
  await list(page).getByRole('button', { name: /架空の読書会/ }).click();
  reply.release();

  await expect(heading(page, /架空の読書会の予約/)).toContainText('確定');
  await expect(detail(page).getByRole('button', { name: '確定にする' })).toHaveCount(0);
});

test('他団体の予約を消す返事の前に、同じ記録へ戻ると、返事で欄が閉じる', async ({ page, request }) => {
  await openedOwn(page, request);
  const reply = await hold(page, OTHERS, 'DELETE');
  await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
  await detail(page).getByRole('button', { name: 'この記録を消す' }).click();
  await reply.sent;
  await list(page).getByRole('button', { name: /架空の読書会/ }).click();
  await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
  reply.release();

  await expect(list(page).getByRole('button', { name: /架空の将棋クラブ/ })).toHaveCount(0);
  await expect(heading(page, '他団体の予約の記録')).toHaveCount(0);
});

test('「読み直す」の返事が遅い間に別の記録を開くと、その画面のまま', async ({ page, request }) => {
  await openedOwn(page, request);
  // 状態の変更を「他の画面で変わった」の返事にして、読み直すの帯を出す
  await page.route(STATUS, (route) => route.fulfill({ status: 409, json: { code: 'STALE', message: '架空: 他の画面で変わりました' } }));
  await detail(page).getByRole('button', { name: '確定にする' }).click();
  const reply = await hold(page, /\/api\/activities\/\d+\/reservations$/, 'GET');
  await page.getByRole('button', { name: '読み直す' }).click();
  await reply.sent;
  await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
  await detail(page).getByLabel(/^団体名・メモ/).fill('架空の直し中');
  const answered = page.waitForResponse(/\/api\/activities\/\d+\/reservations$/);
  reply.release();
  await answered;

  await expect(heading(page, '他団体の予約の記録')).toBeVisible();
  await expect(detail(page).getByLabel(/^団体名・メモ/)).toHaveValue('架空の直し中');
});

test('直している他団体の行を押し直しても、未保存の扱いは残る', async ({ page, request }) => {
  await openedOwn(page, request);
  await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
  await detail(page).getByLabel(/^団体名・メモ/).fill('架空の直し中');
  let asked = 0;
  page.on('dialog', () => (asked += 1)); // 閉じるのは beforeEach の側
  await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
  expect(asked).toBe(0);
  await list(page).getByRole('button', { name: /架空の読書会/ }).click();
  await expect(heading(page, /架空の読書会の予約/)).toBeVisible();
  expect(asked).toBe(1);
});

const track = (page: Page) => page.getByTestId('day-table').getByRole('listitem', { name: /^第 1 会議室/ }).locator('.dt-track');
const selectableRows = (page: Page) => page.getByTestId('day-table').getByRole('group', { name: /の時間を選ぶ/ });

/** 第 1 会議室の行を、14:00 から 15:00 までなぞる（表は 8:00〜22:00） */
async function dragAfternoon(page: Page) {
  await track(page).scrollIntoViewIfNeeded();
  const box = await track(page).boundingBox();
  if (!box) throw new Error('表が見えない');
  const x = (hour: number) => box.x + (box.width * ((hour - 8) * 60 + 7)) / 840;
  const y = box.y + box.height / 2;
  await page.mouse.move(x(14), y);
  await page.mouse.down();
  await page.mouse.move(x(15), y, { steps: 5 });
  await page.mouse.up();
}

test('他団体の予約の追加を送っている間は、表をなぞれない（#155）', async ({ page }) => {
  await open(page);
  const reply = await hold(page, OTHERS, 'POST');
  await fillOther(page, '架空の囲碁クラブ');
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await reply.sent;
  await dragAfternoon(page);
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('13:00');
  await expect(selectableRows(page)).toHaveCount(0);
  await expect(page.getByTestId('day-guide')).toHaveText('送っています。終わるまで、表はなぞれません。');
  reply.release();

  await expect(heading(page, '他団体の予約の記録')).toBeVisible();
  await expect(selectableRows(page)).toHaveCount(4);
});

test('他団体の予約の保存が失敗したら、表をまたなぞれる（#155）', async ({ page, request }) => {
  await otherByApi(request, '架空の将棋クラブ');
  await open(page);
  await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
  await detail(page).getByLabel(/^団体名・メモ/).fill('架空の直し中');
  const reply = await hold(page, OTHERS, 'PUT', 502);
  await detail(page).getByRole('button', { name: '保存', exact: true }).click();
  await reply.sent;
  await dragAfternoon(page);
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('09:00');
  reply.release();

  await expect(page.getByRole('alert')).toBeVisible();
  await dragAfternoon(page);
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('14:00');
});

test('他団体の予約を消している間は表をなぞれず、途中で別の欄へ移ればなぞれる（#155）', async ({ page, request }) => {
  await otherByApi(request, '架空の将棋クラブ');
  await open(page);
  await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
  const reply = await hold(page, OTHERS, 'DELETE');
  await detail(page).getByRole('button', { name: 'この記録を消す' }).click();
  await reply.sent;
  await expect(selectableRows(page)).toHaveCount(0);
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await kind(page, '他団体の予約').click();
  await expect(selectableRows(page)).toHaveCount(4);
  reply.release();
  await expect(list(page).getByRole('button', { name: /架空の将棋クラブ/ })).toHaveCount(0);
});

test('状態を変える返事が遅い間に別の記録を開くと、その画面のまま', async ({ page, request }) => {
  await otherByApi(request, '架空の将棋クラブ');
  await addActivityByApi(request, '架空の読書会', dayFromToday(1));
  await open(page);
  await fillOwn(page);
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await expect(heading(page, /架空の読書会の予約/)).toBeVisible();

  const reply = await hold(page, STATUS, 'PUT');
  await detail(page).getByRole('button', { name: '確定にする' }).click();
  await reply.sent;
  await list(page).getByRole('button', { name: /架空の将棋クラブ/ }).click();
  reply.release();

  await expect(list(page).getByRole('button', { name: /架空の読書会/ })).toContainText('確定');
  await expect(heading(page, '他団体の予約の記録')).toBeVisible();
});
