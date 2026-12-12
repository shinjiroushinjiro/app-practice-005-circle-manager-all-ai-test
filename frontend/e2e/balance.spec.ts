// 収支のタブ（E-1・E-3〜E-6、D-11〜D-13、#85）を、本物の画面 → API → DB の道で確かめる。名前はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';

const today = () => dayFromToday(0);
const thisMonth = () => today().slice(0, 7);
const balance = (page: Page) => page.getByRole('region', { name: '収支' });
const card = (page: Page, title: string) => balance(page).locator('.card', { hasText: title });

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

async function openBalance(page: Page) {
  await page.goto('/');
  await page.getByRole('tab', { name: '収支' }).click();
  await expect(balance(page).getByRole('heading', { level: 2 })).toContainText('の収支');
}

async function addExpenseByUi(page: Page, category: string, amount: string, memo = '') {
  await balance(page).getByRole('button', { name: '＋ 経費を足す' }).click();
  await page.getByLabel('区分（必須）').selectOption({ label: category });
  await page.getByLabel('金額（円・必須）').fill(amount);
  if (memo) await page.getByLabel(/^メモ/).fill(memo);
  await page.getByRole('button', { name: '追加する', exact: true }).click();
}

async function registerOpeningByApi(request: APIRequestContext, startMonth: string, amount: number) {
  const res = await request.post('/api/opening-balance', { data: { startMonth, amount } });
  expect(res.status()).toBe(201);
}

test('初期残高が未登録なら登録を促し、繰越は「—」。登録すると繰越が出る', async ({ page }) => {
  await openBalance(page);
  await expect(balance(page).getByText('初期残高を登録してください')).toBeVisible();
  await expect(card(page, '翌月への繰越')).toContainText('—');
  await page.screenshot({ path: 'test-results/balance-unregistered.png', fullPage: true });

  await balance(page).getByRole('button', { name: '登録する' }).first().click();
  await page.getByLabel('使い始めた月（必須）').fill(thisMonth());
  await page.getByLabel(/^その月の 1 日の残高/).fill('50,000');
  await page.getByRole('button', { name: '登録する' }).last().click();
  await expect(balance(page).getByRole('status')).toContainText('初期残高を');
  await expect(card(page, '前月からの繰越')).toContainText('50,000 円');
  await expect(card(page, '翌月への繰越')).toContainText('50,000 円');
  await expect(balance(page).getByText('初期残高を登録してください')).toHaveCount(0);
});

test('経費を足し・直し・消すと、カードと内訳がすぐ変わる（例 3 の数字）', async ({ page, request }) => {
  await registerOpeningByApi(request, thisMonth(), 50_000);
  await openBalance(page);

  await addExpenseByUi(page, '施設利用料', '4,000');
  await addExpenseByUi(page, '書籍代', '7000', '読書会の本');
  await addExpenseByUi(page, '消耗品', '３０００');
  await addExpenseByUi(page, '管理者の給与', '10000');
  await expect(card(page, '支出')).toContainText('24,000 円');
  await expect(balance(page).getByText('会場の予約から')).toHaveCount(0); // 手で足した経費には付かない（写真で見つけた不具合）
  await expect(card(page, 'その月の差額')).toContainText('マイナス 24,000 円'); // 会費の収入が無い月（見える「−」の他に、読み上げ用の「マイナス」が入る）
  await expect(card(page, '翌月への繰越')).toContainText('26,000 円');
  const breakdown = balance(page).getByRole('region', { name: '区分ごとの内訳' });
  await expect(breakdown).toContainText('書籍代（支出）');
  await expect(breakdown).toContainText('7,000');
  await page.screenshot({ path: 'test-results/balance-month.png', fullPage: true });

  // 直す
  await balance(page).getByRole('button', { name: /書籍代 7,000 円 の経費を直す/ }).click();
  await page.getByLabel('金額（円・必須）').fill('8000');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(card(page, '支出')).toContainText('25,000 円');

  // 消す（確認で「いいえ」なら残る）
  page.once('dialog', (d) => void d.dismiss());
  await balance(page).getByRole('button', { name: /書籍代 8,000 円 の経費を消す/ }).click();
  await expect(card(page, '支出')).toContainText('25,000 円');
  page.once('dialog', (d) => void d.accept());
  await balance(page).getByRole('button', { name: /書籍代 8,000 円 の経費を消す/ }).click();
  await expect(card(page, '支出')).toContainText('17,000 円');
  await expect(balance(page).getByText('読書会の本')).toHaveCount(0);
});

test('会費の記録は、受け取った日の月の収入に入る（会費のタブと収支のタブ）', async ({ page, request }) => {
  await registerOpeningByApi(request, thisMonth(), 0);
  const member = await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', today());
  const paid = await request.post('/api/fees/payments', {
    data: { memberId: member, targetMonth: thisMonth(), receivedOn: today(), feeVersion: 0 },
  });
  expect(paid.status()).toBe(201);
  await openBalance(page);
  await expect(card(page, '収入')).toContainText('3,000 円');
  await expect(card(page, '翌月への繰越')).toContainText('3,000 円');
  await expect(balance(page).getByRole('region', { name: '区分ごとの内訳' })).toContainText('月会費（収入）');
});

test('まだ受け取っていない会費（未払い）は、別枠に出し、収入・繰越には入れない。受け取ると収入に移る（D-61）', async ({ page, request }) => {
  const day = dayFromToday(-1); // 昨日の活動 = 日が過ぎたので、出席した人は未払いになる（D-6）
  const month = day.slice(0, 7);
  await registerOpeningByApi(request, month, 10_000);
  const member = await addMemberByApi(request, '架空 未払野', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', day);
  await openBalance(page);
  if (month !== thisMonth()) await balance(page).getByRole('button', { name: '前の月' }).click();

  const unpaid = balance(page).getByLabel('まだ受け取っていない会費');
  await expect(unpaid).toContainText('1 人 ＝ 3,000 円');
  await expect(card(page, '収入')).toContainText('0 円'); // 受け取った分だけ
  await expect(card(page, '翌月への繰越')).toContainText('10,000 円'); // 未払いは繰越に入らない
  await page.screenshot({ path: 'test-results/balance-unpaid.png', fullPage: true });

  // 年の表にも出る（参考の列）
  await balance(page).getByRole('button', { name: '年の収支（1〜12 月）' }).click();
  await expect(balance(page).getByRole('columnheader', { name: '（参考）未払いの会費' })).toBeVisible();
  await expect(balance(page).getByRole('row', { name: /年の合計/ })).toContainText('1 人 3,000 円');
  await page.screenshot({ path: 'test-results/balance-year-unpaid.png', fullPage: true });

  // 受け取りを記録すると、未払いが 0 になり、収入に入る（受け取った日 = 今日）
  const paid = await request.post('/api/fees/payments', {
    data: { memberId: member, targetMonth: month, receivedOn: today(), feeVersion: 0 },
  });
  expect(paid.status()).toBe(201);
  await page.reload();
  await page.getByRole('tab', { name: '収支' }).click();
  if (month !== thisMonth()) await balance(page).getByRole('button', { name: '前の月' }).click();
  await expect(balance(page).getByLabel('まだ受け取っていない会費')).toContainText('0 人 ＝ 0 円');
});

test('入力の間違いは、保存の前に理由を出す。初期残高の月より前の日付は入れられない（D-11）', async ({ page, request }) => {
  await registerOpeningByApi(request, thisMonth(), 0);
  await openBalance(page);
  await balance(page).getByRole('button', { name: '＋ 経費を足す' }).click();
  await page.getByLabel('金額（円・必須）').fill('0');
  await balance(page).getByLabel('日付（必須）').fill(`${Number(thisMonth().slice(0, 4)) - 1}-01-05`);
  await page.getByRole('button', { name: '追加する', exact: true }).click();
  await expect(page.locator('#expense-amount-err')).toHaveText('金額は 1〜1,000,000 円です');
  await expect(page.locator('#expense-date-err')).toContainText('より前の日付は入れられません');
  await expect(page.getByLabel('金額（円・必須）')).toHaveAttribute('aria-invalid', 'true');
  // 直すと、理由は消える
  await page.getByLabel('金額（円・必須）').fill('100');
  await expect(page.locator('#expense-amount-err')).toHaveCount(0);
});

test('繰越がマイナスなら赤で見せ、止めない（D-12）', async ({ page, request }) => {
  await registerOpeningByApi(request, thisMonth(), 1_000);
  await openBalance(page);
  await addExpenseByUi(page, '書籍代', '5000');
  const carry = card(page, '翌月への繰越');
  await expect(carry).toContainText('マイナス 4,000 円');
  await expect(carry.locator('.red')).toBeVisible();
  await expect(carry.getByText('−')).toBeVisible(); // 色だけに頼らず、「−」も出す
});

test('年の収支: 1〜12 月の表と合計が出て、月を押すとその月へ移る', async ({ page, request }) => {
  await registerOpeningByApi(request, thisMonth(), 1_000);
  const res = await request.post('/api/expenses', {
    data: { spentOn: today(), category: 'BOOK', amount: 400, memo: '' },
  });
  expect(res.status()).toBe(201);
  await openBalance(page);
  await balance(page).getByRole('button', { name: '年の収支（1〜12 月）' }).click();
  await expect(balance(page).getByRole('heading', { level: 2 })).toContainText('年の収支');
  const table = balance(page).getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(14); // 見出し + 12 か月 + 合計
  await expect(table.getByRole('row', { name: /の合計/ })).toContainText('400 円');
  await page.screenshot({ path: 'test-results/balance-year.png', fullPage: true });

  const m = Number(thisMonth().slice(5));
  await table.getByRole('button', { name: `${m} 月の収支を開く` }).click();
  await expect(balance(page).getByRole('heading', { level: 2 })).toContainText(`${m} 月の収支`);
  await expect(balance(page).getByRole('cell', { name: '書籍代', exact: true })).toBeVisible(); // 支出の一覧に出ている
});

test('他の画面で経費が消されていたら、直そうとした時に知らせて読み直せる', async ({ page, request }) => {
  const res = await request.post('/api/expenses', {
    data: { spentOn: today(), category: 'BOOK', amount: 400, memo: '' },
  });
  const created = (await res.json()) as { id: number };
  await openBalance(page);
  await balance(page).getByRole('button', { name: /の経費を直す/ }).click();
  expect((await request.delete(`/api/expenses/${created.id}`)).status()).toBe(204); // 別のウィンドウで消した
  await page.getByLabel('金額（円・必須）').fill('500');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  const alert = balance(page).getByRole('alert');
  await expect(alert).toContainText('見つかりません');
  await alert.getByRole('button', { name: '読み直す' }).click();
  await expect(balance(page).getByText('この月の経費はまだありません。')).toBeVisible();
  await expect(page.getByRole('form', { name: '経費を直す' })).toHaveCount(0);
});

test('古い画面で保存しようとしたら断り、入力は残る。通信が切れた時も同じ', async ({ page, request }) => {
  const res = await request.post('/api/expenses', {
    data: { spentOn: today(), category: 'BOOK', amount: 400, memo: '' },
  });
  const created = (await res.json()) as { id: number };
  await openBalance(page);
  await balance(page).getByRole('button', { name: /の経費を直す/ }).click();
  const other = await request.put(`/api/expenses/${created.id}`, {
    data: { spentOn: today(), category: 'BOOK', amount: 900, memo: '', version: 0 },
  });
  expect(other.status()).toBe(200); // 別のウィンドウで直した（版が進む）
  await page.getByLabel('金額（円・必須）').fill('500');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(balance(page).getByRole('alert')).toContainText('他の画面で変わりました');

  // 通信が切れた時: 帯に理由を出し、書きかけは残す
  await page.route('**/api/expenses/*', (route) => route.abort());
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(balance(page).getByRole('alert')).toContainText('サーバーにつながりませんでした');
  await expect(page.getByLabel('金額（円・必須）')).toHaveValue('500');
});

test('書きかけがある時に月を変えようとすると確かめる。やめると移らない', async ({ page, request }) => {
  await registerOpeningByApi(request, thisMonth(), 0);
  await openBalance(page);
  const heading = balance(page).getByRole('heading', { level: 2 });
  const before = await heading.textContent();
  await balance(page).getByRole('button', { name: '＋ 経費を足す' }).click();
  page.once('dialog', (d) => void d.dismiss());
  await balance(page).getByRole('button', { name: '次の月' }).click();
  await expect(heading).toHaveText(before ?? '');
  await expect(page.getByLabel('金額（円・必須）')).toBeVisible();
});
