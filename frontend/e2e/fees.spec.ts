// 月会費（F-1〜F-3・D-4・D-6）を、本物の画面 → API → テスト専用の DB の道で確かめる（#38）。
// 先月の活動を使う（先月の日はいつも過ぎているので、今日の日付に左右されない）。名前はすべて架空。
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';

const area = (page: Page) => page.getByRole('region', { name: '会費' });
const row = (page: Page, name: string) => area(page).getByRole('row', { name: new RegExp(name) });

/** 先月（2026-11 の形）と、その 10 日 */
function lastMonth(): { month: string; day10: string; label: string } {
  const [y, m] = dayFromToday(0).split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 2, 10));
  const month = d.toISOString().slice(0, 7);
  return { month, day10: `${month}-10`, label: `${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月の会費` };
}

async function markAbsent(request: APIRequestContext, activityId: number, memberId: number) {
  const res = await request.put(`/api/activities/${activityId}/attendances/${memberId}`, { data: { absent: true } });
  expect(res.status()).toBe(200);
}

/** 先月の活動に、出席した人（出田）と欠席した人（欠野）がいる状態で、先月の会費を開く */
async function openLastMonth(page: Page, request: APIRequestContext) {
  const lm = lastMonth();
  const present = await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  const absent = await addMemberByApi(request, '架空 欠野', dayFromToday(-90));
  const act = await addActivityByApi(request, '架空の読書会', lm.day10);
  await markAbsent(request, act, absent);
  await page.goto('/');
  await page.getByRole('tab', { name: '会費' }).click();
  await area(page).getByRole('button', { name: '前の月' }).click();
  await expect(area(page).getByRole('heading', { name: lm.label })).toBeVisible();
  return { present, absent, lm };
}

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

test('出席して払っていない人を未払いに出し、受け取りを記録すると払い済みになる', async ({ page, request }) => {
  await openLastMonth(page, request);

  await expect(area(page)).toContainText('未払い 1 人 ＝ 3,000 円（架空 出田）'); // 人数と合計金額（添削 B3・D-60）
  await expect(row(page, '架空 出田')).toContainText('未払い');
  await expect(row(page, '架空 欠野')).toContainText('集めない');
  await page.screenshot({ path: 'test-results/fees-unpaid.png', fullPage: true });

  await row(page, '架空 出田').getByRole('button', { name: '架空 出田 さんの会費を受け取る' }).click();
  await expect(row(page, '架空 出田').getByLabel('受け取った日')).toHaveValue(dayFromToday(0));
  await row(page, '架空 出田').getByRole('button', { name: '3,000 円 を記録する' }).click();

  await expect(area(page).getByRole('status')).toContainText('架空 出田 さん');
  await expect(row(page, '架空 出田')).toContainText(`払い済み （${dayFromToday(0).replaceAll('-', '/')} 受け取り・3,000 円）`);
  await expect(area(page)).toContainText('未払い 0 人');
  await expect(area(page)).toContainText('受け取り 1 人 ＝ 3,000 円');
});

test('これから（参加予定）の行は黄色で、「受け取る」は未払いの行と同じ位置（D-67・#160）', async ({ page, request }) => {
  await openLastMonth(page, request);
  const [y, m] = dayFromToday(0).split('-').map(Number) as [number, number];
  const nextMonth = new Date(Date.UTC(y, m, 10)).toISOString().slice(0, 7);
  await addActivityByApi(request, '架空の次の会', `${nextMonth}-10`);
  const button = row(page, '架空 出田').getByRole('button', { name: /受け取る/ });
  await expect(row(page, '架空 出田')).toContainText('未払い');
  const unpaidBox = await button.boundingBox();

  await area(page).getByRole('button', { name: '次の月' }).click();
  await area(page).getByRole('button', { name: '次の月' }).click();
  await expect(row(page, '架空 出田')).toContainText('これから（参加予定）');
  await expect(row(page, '架空 出田')).toHaveCSS('background-color', 'rgb(255, 246, 214)');
  const plannedBox = await button.boundingBox();
  if (!unpaidBox || !plannedBox) throw new Error('ボタンが見えない');
  expect(Math.abs(unpaidBox.x - plannedBox.x)).toBeLessThanOrEqual(1);
});

test('会費の列は名前のすぐ右。長い名前と多い日付でも、1024px で受け取りの欄がはみ出さない（#133）', async ({ page, request }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  const name = `架空${'長'.repeat(48)}`; // 名前の上限の 50 文字
  await addMemberByApi(request, name, dayFromToday(-90));
  const { month } = lastMonth();
  for (let d = 1; d <= 8; d++) await addActivityByApi(request, `架空の会 ${d}`, `${month}-0${d}`);
  await page.goto('/');
  await page.getByRole('tab', { name: '会費' }).click();
  await area(page).getByRole('button', { name: '前の月' }).click();

  await expect(area(page).getByRole('columnheader').nth(1)).toHaveText(/月の会費$/);
  const button = area(page).getByRole('button', { name: `${name} さんの会費を受け取る` });
  const nameBox = await row(page, name).getByRole('rowheader').boundingBox();
  const buttonBox = await button.boundingBox();
  if (!nameBox || !buttonBox) throw new Error('名前かボタンが見えない');
  expect(buttonBox.x - (nameBox.x + nameBox.width)).toBeLessThan(250);

  await button.click();
  await expect(area(page).getByLabel('受け取った日')).toBeVisible();
  expect(await page.locator(':root').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(1024);
  // 画面の横スクロールが出なくても、表が枠からはみ出すことがある
  const tableBox = await area(page).getByRole('table').boundingBox();
  const areaBox = await area(page).boundingBox();
  if (!tableBox || !areaBox) throw new Error('表が見えない');
  expect(tableBox.x + tableBox.width).toBeLessThanOrEqual(areaBox.x + areaBox.width);
  await page.screenshot({ path: 'test-results/fees-pay-1024.png', fullPage: true });
});

test('活動の出欠の表も、長い名前で受け取りの欄を開いて、1024px の枠に収まる（#133）', async ({ page, request }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  const name = `架空${'長'.repeat(48)}`;
  await addMemberByApi(request, name, dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', dayFromToday(0));
  await page.goto('/');
  await page.getByRole('button', { name: `${name} さんの会費を受け取る` }).click();
  await expect(page.getByLabel('受け取った日')).toBeVisible();

  expect(await page.locator(':root').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(1024);
  const table = page.locator('.attend-table');
  const tableBox = await table.boundingBox();
  const parentBox = await table.locator('..').boundingBox();
  if (!tableBox || !parentBox) throw new Error('表が見えない');
  expect(tableBox.x + tableBox.width).toBeLessThanOrEqual(parentBox.x + parentBox.width + 1);
  await page.screenshot({ path: 'test-results/fees-activity-pay-1024.png', fullPage: true });
});

test('先の日付では記録できない（画面で止める）', async ({ page, request }) => {
  await openLastMonth(page, request);
  await row(page, '架空 出田').getByRole('button', { name: /受け取る/ }).click();
  await row(page, '架空 出田').getByLabel('受け取った日').fill(dayFromToday(1));
  await row(page, '架空 出田').getByRole('button', { name: /を記録する/ }).click();
  await expect(row(page, '架空 出田')).toContainText('先の日付は入れられません');
});

test('他の画面で先に記録されていたら断り、読み直すと払い済みになる', async ({ page, request }) => {
  const { present, lm } = await openLastMonth(page, request);
  await row(page, '架空 出田').getByRole('button', { name: /受け取る/ }).click();

  // 別のタブで、同じ人・同じ月を先に記録した（ここでは API で）
  const res = await request.post('/api/fees/payments', {
    data: { memberId: present, targetMonth: lm.month, receivedOn: dayFromToday(0), feeVersion: 0 },
  });
  expect(res.status()).toBe(201);

  await row(page, '架空 出田').getByRole('button', { name: /を記録する/ }).click();
  await expect(area(page).getByRole('alert')).toContainText('もう記録されています');
  await area(page).getByRole('button', { name: '読み直す' }).click();
  await expect(row(page, '架空 出田')).toContainText('払い済み');
  await expect(area(page).getByRole('alert')).toHaveCount(0);
});

test('受け取りの途中でタブを移り、戻った時に記録済みなら、受け取りの欄を閉じる', async ({ page, request }) => {
  const { present, lm } = await openLastMonth(page, request);
  await row(page, '架空 出田').getByRole('button', { name: /受け取る/ }).click();
  await page.getByRole('tab', { name: '活動' }).click();
  const res = await request.post('/api/fees/payments', {
    data: { memberId: present, targetMonth: lm.month, receivedOn: dayFromToday(0), feeVersion: 0 },
  });
  expect(res.status()).toBe(201);
  await page.getByRole('tab', { name: '会費' }).click();
  await expect(row(page, '架空 出田')).toContainText('払い済み');
  await expect(row(page, '架空 出田').getByLabel('受け取った日')).toHaveCount(0);
});

test('月会費を変えると、これからの記録から効く。古い画面の金額のままでは記録できない', async ({ page, request }) => {
  await openLastMonth(page, request);

  // 画面で 3,500 円に変える（確認を出す）
  await area(page).getByRole('button', { name: '変える' }).click();
  await area(page).getByLabel('月会費（円）').fill('3,500');
  page.once('dialog', (d) => void d.accept());
  await area(page).getByRole('button', { name: '保存' }).click();
  await expect(area(page)).toContainText('月会費: 3,500 円');

  // 別のタブで 4,000 円に変えた（ここでは API で）
  const res = await request.put('/api/fees/settings', { data: { monthlyFee: 4000, version: 1 } });
  expect(res.status()).toBe(200);

  await row(page, '架空 出田').getByRole('button', { name: /受け取る/ }).click();
  await row(page, '架空 出田').getByRole('button', { name: '3,500 円 を記録する' }).click();
  await expect(area(page).getByRole('alert')).toContainText('今は 4,000 円');
  await area(page).getByRole('button', { name: '読み直す' }).click();
  await expect(area(page)).toContainText('月会費: 4,000 円');
  await expect(row(page, '架空 出田')).toContainText('未払い');
});

test('通信が切れたら知らせ、受け取りの欄は残る', async ({ page, request }) => {
  await openLastMonth(page, request);
  await row(page, '架空 出田').getByRole('button', { name: /受け取る/ }).click();
  await page.route('**/api/fees/payments', (route) => route.abort('connectionrefused'));
  await row(page, '架空 出田').getByRole('button', { name: /を記録する/ }).click();
  await expect(area(page).getByRole('alert')).toContainText('サーバーにつながりませんでした');
  await expect(row(page, '架空 出田').getByLabel('受け取った日')).toBeVisible();
});

// ---- 会費の後半（F-4〜F-6、#40） ----

const attendance = (page: Page) => page.getByRole('region', { name: '活動の詳細' });
const history = (page: Page) => page.getByRole('region', { name: '会費の支払い' });

/** 対象の月が前の年なら（1 月に先月を見る時）、閉じている記録を開く（D-66） */
async function showPastIfNeeded(page: Page, month: string) {
  if (month.slice(0, 4) === dayFromToday(0).slice(0, 4)) return;
  await history(page).getByRole('button', { name: /年以前の記録/ }).click();
}

/** 対象の月ごとに、出席する活動を作ってから、支払いを記録する */
async function payMonths(request: APIRequestContext, memberId: number, months: string[]) {
  for (const month of months) {
    await addActivityByApi(request, `架空の会 ${month}`, `${month}-10`);
    const res = await request.post('/api/fees/payments', {
      data: { memberId, targetMonth: month, receivedOn: dayFromToday(0), feeVersion: 0 },
    });
    expect(res.status()).toBe(201);
  }
}

async function openMember(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await page.getByRole('region', { name: 'メンバーの一覧' }).getByRole('button', { name: new RegExp(name) }).click();
}

test('支払いの履歴は今年の分を出し、今年より前はボタンで開閉する。開いたまま取り消せる（D-66・#158）', async ({ page, request }) => {
  const year = Number(dayFromToday(0).slice(0, 4));
  const id = await addMemberByApi(request, '架空 出田', `${year - 2}-01-01`);
  await payMonths(request, id, [`${year - 2}-05`, `${year - 1}-12`, `${year}-01`]);
  await openMember(page, '架空 出田');

  const rows = history(page).getByRole('row');
  const toggle = history(page).getByRole('button', { name: `${year - 1} 年以前の記録（2 件）` });
  await expect(history(page).getByRole('table')).toHaveCount(1);
  await expect(rows).toHaveCount(2); // 見出し + 今年の 1 件
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  // 横に広げず、左に詰める
  const tableBox = await history(page).getByRole('table').boundingBox();
  const boxBox = await history(page).boundingBox();
  if (!tableBox || !boxBox) throw new Error('表が見えない');
  expect(tableBox.width).toBeLessThan(boxBox.width * 0.75);

  await toggle.click();
  await expect(history(page).getByRole('table')).toHaveCount(2);
  await expect(rows).toHaveCount(5);
  await page.screenshot({ path: 'test-results/fees-history.png', fullPage: true });

  page.once('dialog', (d) => void d.accept());
  await history(page).getByRole('button', { name: `${year - 2} 年 5 月の記録を取り消す` }).click();
  await expect(history(page).getByRole('status')).toContainText('記録を消しました');
  await expect(history(page).getByRole('table')).toHaveCount(2); // 開いたまま
  await history(page).getByRole('button', { name: `${year - 1} 年以前の記録（1 件）` }).click();
  await expect(history(page).getByRole('table')).toHaveCount(1);
});

test('今年の支払いが無い人は、無いと出し、前の年はボタンから開ける（D-66）', async ({ page, request }) => {
  const year = Number(dayFromToday(0).slice(0, 4));
  const id = await addMemberByApi(request, '架空 欠野', `${year - 1}-01-01`);
  await payMonths(request, id, [`${year - 1}-12`]);
  await openMember(page, '架空 欠野');

  await expect(history(page)).toContainText(`${year} 年の支払いの記録はありません。`);
  await history(page).getByRole('button', { name: `${year - 1} 年以前の記録（1 件）` }).click();
  await expect(history(page).getByRole('row', { name: new RegExp(`${year - 1} 年 12 月`) })).toBeVisible();
});

test('活動の出欠の表で、その場で会費を受け取れる（受け取った日の初めの値は活動の日）', async ({ page, request }) => {
  const lm = lastMonth();
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', lm.day10);
  await page.goto('/');
  // 先の活動が無いので、開いた時は今月。先月へ移ってから選ぶ
  await expect(page.getByRole('region', { name: '活動の一覧' })).toContainText('この月の活動はありません');
  await page.getByRole('region', { name: '活動の一覧' }).getByRole('button', { name: '前の月' }).click();
  await page.getByRole('region', { name: '活動の一覧' }).getByRole('button', { name: /架空の読書会/ }).click();

  const r = attendance(page).getByRole('row', { name: /架空 出田/ });
  await expect(r).toContainText('未払い');
  await r.getByRole('button', { name: '架空 出田 さんの会費を受け取る' }).click();
  await expect(r.getByLabel('受け取った日')).toHaveValue(lm.day10);
  await r.getByRole('button', { name: '3,000 円 を記録する' }).click();
  await expect(r).toContainText(`払い済み （${lm.day10.replaceAll('-', '/')}）`);
  await page.screenshot({ path: 'test-results/fees-activity.png', fullPage: true });

  // 会費のタブにも出る
  await page.getByRole('tab', { name: '会費' }).click();
  await area(page).getByRole('button', { name: '前の月' }).click();
  await expect(row(page, '架空 出田')).toContainText('払い済み');
});

/** 今日の活動を開く（今月の 1 日より後なら、今月の過ぎた日の活動も作れる） */
async function openTodayActivity(page: Page) {
  await page.goto('/');
  // 開いた時は、次の活動（今日）が選ばれている（H-1）
  await expect(attendance(page).getByRole('heading', { level: 2 })).toContainText('架空の今日の会');
}

test('受け取りの途中の人が休止で表から外れたら、受け取りの欄を閉じ、ほかの人の受け取りを押せる', async ({ page, request }) => {
  test.skip(dayFromToday(0).endsWith('-01'), '今月の過ぎた日が無い（1 日）');
  const a = await addMemberByApi(request, '架空 休田', dayFromToday(-90));
  await addMemberByApi(request, '架空 残田', dayFromToday(-90));
  await addActivityByApi(request, '架空の前の会', `${dayFromToday(0).slice(0, 7)}-01`); // 今月の過ぎた日 → 休田さんは未払い
  await addActivityByApi(request, '架空の今日の会', dayFromToday(0));
  await openTodayActivity(page);
  await attendance(page).getByRole('button', { name: '架空 休田 さんの会費を受け取る' }).click();

  // メンバーのタブで休止にした（ここでは API で）→ 今日の活動の対象から外れる（A-6）
  await page.getByRole('tab', { name: 'メンバー' }).click();
  const m = (await (await request.get(`/api/members/${a}`)).json()) as { version: number };
  expect((await request.put(`/api/members/${a}/status`, { data: { status: 'PAUSED', version: m.version } })).status()).toBe(200);
  await page.getByRole('tab', { name: '活動' }).click();

  await expect(attendance(page).getByRole('row', { name: /架空 休田/ })).toHaveCount(0);
  await expect(attendance(page).getByRole('button', { name: '架空 残田 さんの会費を受け取る' })).toBeEnabled();
});

test('会費の断りで「出欠と会費を読み直す」を押しても、活動の書きかけは残る', async ({ page, request }) => {
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の今日の会', dayFromToday(0));
  await openTodayActivity(page);
  await attendance(page).getByRole('button', { name: '編集' }).click();
  await attendance(page).getByLabel(/題名/).fill('架空の今日の会（書きかけ）');
  await attendance(page).getByRole('button', { name: '架空 出田 さんの会費を受け取る' }).click();

  // 別のタブで月会費を変えた（ここでは API で）
  expect((await request.put('/api/fees/settings', { data: { monthlyFee: 4000, version: 0 } })).status()).toBe(200);
  await attendance(page).getByRole('button', { name: '3,000 円 を記録する' }).click();
  await expect(attendance(page).getByRole('alert')).toContainText('今は 4,000 円');
  await attendance(page).getByRole('button', { name: '出欠と会費を読み直す' }).click();

  await expect(attendance(page).getByLabel(/題名/)).toHaveValue('架空の今日の会（書きかけ）');
  await attendance(page).getByRole('button', { name: '架空 出田 さんの会費を受け取る' }).click();
  await attendance(page).getByRole('button', { name: '4,000 円 を記録する' }).click();
  await expect(attendance(page).getByRole('row', { name: /架空 出田/ })).toContainText('払い済み');
});

test('会費が読めなかったら知らせ、もう一度読み込める', async ({ page, request }) => {
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の今日の会', dayFromToday(0));
  await page.route('**/api/fees?month=*', (route) => route.abort('connectionrefused'));
  await openTodayActivity(page);
  await expect(attendance(page).getByRole('alert')).toContainText('会費を読み込めませんでした');
  await page.unroute('**/api/fees?month=*');
  await attendance(page).getByRole('button', { name: 'もう一度読み込む' }).click();
  await expect(attendance(page).getByRole('row', { name: /架空 出田/ })).toContainText('まだ');
});

test('メンバーの画面で支払いの履歴を見て、確認のうえ取り消すと未払いに戻る', async ({ page, request }) => {
  const { present, lm } = await openLastMonth(page, request);
  const res = await request.post('/api/fees/payments', {
    data: { memberId: present, targetMonth: lm.month, receivedOn: dayFromToday(0), feeVersion: 0 },
  });
  expect(res.status()).toBe(201);

  await page.getByRole('tab', { name: 'メンバー' }).click();
  await page.getByRole('region', { name: 'メンバーの一覧' }).getByRole('button', { name: /架空 出田/ }).click();
  const label = lm.label.replace('の会費', '');
  await showPastIfNeeded(page, lm.month);
  await expect(history(page)).toContainText(label);
  await expect(history(page)).toContainText('3,000 円');

  // 確認で「キャンセル」なら消えない
  page.once('dialog', (d) => void d.dismiss());
  await history(page).getByRole('button', { name: `${label}の記録を取り消す` }).click();
  await expect(history(page)).toContainText('3,000 円');

  page.once('dialog', (d) => {
    expect(d.message()).toContain('元に戻せません');
    void d.accept();
  });
  await history(page).getByRole('button', { name: `${label}の記録を取り消す` }).click();
  await expect(history(page).getByRole('status')).toContainText('消しました');
  await expect(history(page).getByText('支払いの記録はありません。', { exact: true })).toBeVisible();

  await page.getByRole('tab', { name: '会費' }).click();
  await expect(row(page, '架空 出田')).toContainText('未払い');
});

test('他の画面で先に取り消されていたら知らせ、履歴を読み直す', async ({ page, request }) => {
  const { present, lm } = await openLastMonth(page, request);
  const res = await request.post('/api/fees/payments', {
    data: { memberId: present, targetMonth: lm.month, receivedOn: dayFromToday(0), feeVersion: 0 },
  });
  expect(res.status()).toBe(201);
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await page.getByRole('region', { name: 'メンバーの一覧' }).getByRole('button', { name: /架空 出田/ }).click();
  const label = lm.label.replace('の会費', '');
  await showPastIfNeeded(page, lm.month);
  await expect(history(page)).toContainText(label);

  // 別のタブで先に取り消した（ここでは API で）
  const list = (await (await request.get(`/api/fees/payments?memberId=${present}`)).json()) as { id: number }[];
  expect((await request.delete(`/api/fees/payments/${list[0]!.id}?memberId=${present}`)).status()).toBe(204);

  page.once('dialog', (d) => void d.accept());
  await history(page).getByRole('button', { name: `${label}の記録を取り消す` }).click();
  await expect(history(page).getByRole('alert')).toContainText('見つかりません');
  await expect(history(page).getByText('支払いの記録はありません。', { exact: true })).toBeVisible();
});

test('活動のタブで欠席にしてから戻ると、未払いが消える', async ({ page, request }) => {
  const { present } = await openLastMonth(page, request);
  await expect(row(page, '架空 出田')).toContainText('未払い');
  const acts = (await (await request.get(`/api/activities?month=${lastMonth().month}`)).json()) as { id: number }[];
  await page.getByRole('tab', { name: '活動' }).click();
  await markAbsent(request, acts[0]!.id, present);
  await page.getByRole('tab', { name: '会費' }).click();
  await expect(row(page, '架空 出田')).toContainText('集めない');
  await expect(area(page)).toContainText('未払い 0 人');
});
