// 会場予約 その 2（R-3 他団体の予約・R-4 施設の利用不可日、D-43・D-44、#72）を、本物の画面 → API → テスト専用の DB の道で確かめる。団体名・理由はすべて架空。
import type { Dialog, Page } from '@playwright/test';
import { dayFromToday, expect, resetDb, showAddPanel, test } from './fixtures';

const NETWORK = 'サーバーにつながりませんでした';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const list = (page: Page) => page.getByRole('region', { name: '予約の一覧' });
const detail = (page: Page) => page.getByRole('region', { name: '予約の詳細' });
const openVenue = (page: Page) => page.getByRole('tab', { name: '会場' }).click();

async function startAdd(page: Page, kind: '他団体の予約' | '施設の利用不可日') {
  await showAddPanel(page);
  await detail(page).getByRole('button', { name: kind, exact: true }).click();
}

async function addOther(page: Page, opts: { room?: string; start: string; end: string; label?: string; day?: string }) {
  await startAdd(page, '他団体の予約');
  await detail(page).getByLabel('部屋（必須）').selectOption({ label: opts.room ?? '第 1 会議室' });
  await detail(page).getByLabel('日付（必須）').fill(opts.day ?? dayFromToday(2));
  await detail(page).getByLabel('開始（15 分ごと）').fill(opts.start);
  await detail(page).getByLabel('終了').fill(opts.end);
  if (opts.label) await detail(page).getByLabel(/^団体名・メモ/).fill(opts.label);
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
}

test('他団体の予約を記録すると、一覧に「他団体」で並び、開き直しても残る（R-3）', async ({ page }) => {
  await page.goto('/');
  await openVenue(page);
  await expect(list(page).getByText('この月の予約・利用不可日はありません')).toBeVisible();

  await addOther(page, { start: '13:00', end: '15:00', label: '架空の囲碁クラブ' });
  await expect(detail(page).getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();
  await expect(list(page).getByRole('button', { name: /第 1 会議室/ })).toContainText('他団体・架空の囲碁クラブ');
  await page.screenshot({ path: 'test-results/venue-other.png', fullPage: true });

  await page.reload();
  await openVenue(page);
  await expect(list(page).getByRole('button', { name: /13:00〜15:00 第 1 会議室/ })).toContainText('他団体');
});

test('他団体の予約は、同じ部屋・時間が重なると記録できない。接する時間なら記録できる（D-70）', async ({ page }) => {
  await page.goto('/');
  await openVenue(page);
  await addOther(page, { start: '13:00', end: '15:00', label: 'A' });
  await expect(detail(page).getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();
  await addOther(page, { start: '14:00', end: '16:00', label: 'B' });
  await expect(detail(page).getByText('この部屋のその時間は、もう予約があります（他団体 13:00〜15:00 A）', { exact: false })).toBeVisible();
  await expect(list(page).getByRole('button', { name: /他団体・B/ })).toHaveCount(0);
  await detail(page).getByLabel('開始（15 分ごと）').fill('15:00');
  await detail(page).getByRole('button', { name: '追加する' }).click();
  await expect(list(page).getByRole('button', { name: /他団体・B/ })).toBeVisible();
});

test('他団体の予約を直し、消せる。やめると消えない', async ({ page }) => {
  await page.goto('/');
  await openVenue(page);
  await addOther(page, { start: '13:00', end: '15:00', label: 'A' });
  await expect(detail(page).getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();

  await detail(page).getByLabel('部屋（必須）').selectOption({ label: '多目的室' });
  await detail(page).getByRole('button', { name: '保存' }).click();
  await expect(list(page).getByRole('button', { name: /多目的室/ })).toContainText('他団体・A');

  page.once('dialog', (d) => void d.dismiss());
  await detail(page).getByRole('button', { name: 'この記録を消す' }).click();
  await expect(list(page).getByRole('button', { name: /多目的室/ })).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await detail(page).getByRole('button', { name: 'この記録を消す' }).click();
  await expect(list(page).getByText('この月の予約・利用不可日はありません')).toBeVisible();
});

test('他団体の予約の入力の間違いは、送らずに欄の近くに出す', async ({ page }) => {
  await page.goto('/');
  await openVenue(page);
  await startAdd(page, '他団体の予約');
  await detail(page).getByLabel('開始（15 分ごと）').fill('15:00');
  await detail(page).getByLabel('終了').fill('13:00');
  await detail(page).getByLabel(/^団体名・メモ/).fill('あ'.repeat(31));
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await expect(detail(page).getByText('部屋を選んでください')).toBeVisible();
  await expect(detail(page).getByText('日付を入れてください')).toBeVisible();
  await expect(detail(page).getByText('終了は、開始より後にしてください')).toBeVisible();
  await expect(detail(page).getByText('団体名・メモは 30 文字までにしてください')).toBeVisible();
});

test('利用不可日を、全部の部屋・1 つの部屋で記録し、同じ範囲の二重は断り、消せる（R-4・D-44）', async ({ page }) => {
  const day = dayFromToday(2);
  await page.goto('/');
  await openVenue(page);

  await startAdd(page, '施設の利用不可日');
  await detail(page).getByLabel('日付（必須）').fill(day);
  await detail(page).getByLabel(/^理由/).fill('架空の年末点検');
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await expect(list(page).getByRole('button', { name: /全部の部屋/ })).toContainText('利用不可・架空の年末点検');
  await page.screenshot({ path: 'test-results/venue-closed.png', fullPage: true });

  // 同じ日・同じ範囲（全部）をもう一度
  await startAdd(page, '施設の利用不可日');
  await detail(page).getByLabel('日付（必須）').fill(day);
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('もう記録されています');
  await expect(detail(page).getByLabel('日付（必須）')).toHaveValue(day); // 入力は残る

  // 範囲が違えば入る
  await detail(page).getByLabel('範囲').selectOption({ label: '多目的室だけ' });
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await expect(list(page).getByRole('button', { name: /多目的室/ })).toContainText('利用不可');

  page.once('dialog', (d) => void d.accept());
  await detail(page).getByRole('button', { name: 'この記録を消す' }).click();
  await expect(list(page).getByRole('button', { name: /多目的室/ })).toHaveCount(0);
  await expect(list(page).getByRole('button', { name: /全部の部屋/ })).toBeVisible();
});

test('利用不可日の日付が空なら、送らずに断る', async ({ page }) => {
  await page.goto('/');
  await openVenue(page);
  await startAdd(page, '施設の利用不可日');
  await detail(page).getByLabel(/^理由/).fill('架空の点検');
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await expect(detail(page).getByText('日付を入れてください')).toBeVisible();
});

test('一覧は日付と時刻の順で、同じ日は利用不可日が先頭に並ぶ', async ({ page }) => {
  const day = dayFromToday(2);
  await page.goto('/');
  await openVenue(page);
  await addOther(page, { start: '13:00', end: '15:00', label: 'あとの団体', day });
  await expect(detail(page).getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();
  await addOther(page, { start: '09:00', end: '10:00', label: 'さきの団体', day });
  await expect(detail(page).getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();
  await startAdd(page, '施設の利用不可日');
  await detail(page).getByLabel('日付（必須）').fill(day);
  await detail(page).getByRole('button', { name: '追加する', exact: true }).click();
  await expect(list(page).getByRole('button', { name: /利用不可/ })).toBeVisible();

  const rows = await list(page).getByRole('button').allTextContents();
  const joined = rows.filter((t) => /利用不可|他団体/.test(t));
  expect(joined[0]).toContain('利用不可');
  expect(joined[1]).toContain('さきの団体');
  expect(joined[2]).toContain('あとの団体');
});

test('2 つのタブで同じ他団体の予約を変えると、後の方を断り、読み直すと新しくなる', async ({ page, context }) => {
  await page.goto('/');
  await openVenue(page);
  await addOther(page, { start: '13:00', end: '15:00', label: 'A' });
  await expect(detail(page).getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();
  const other = await context.newPage();
  await other.goto('/');
  await openVenue(other);
  await list(other).getByRole('button', { name: /他団体・A/ }).click();

  await detail(page).getByLabel(/^団体名・メモ/).fill('A（先に直した）');
  await detail(page).getByRole('button', { name: '保存' }).click();
  await expect(list(page).getByRole('button', { name: /A（先に直した）/ })).toBeVisible();

  await detail(other).getByLabel(/^団体名・メモ/).fill('A（後で直した）');
  await detail(other).getByRole('button', { name: '保存' }).click();
  await expect(other.getByRole('alert')).toContainText('他の画面で変わりました');
  await other.getByRole('button', { name: '読み直す' }).click();
  await expect(list(other).getByRole('button', { name: /A（先に直した）/ })).toBeVisible();
});

test('通信が切れたら、記録できたように見せず、入力を残す', async ({ page }) => {
  await page.goto('/');
  await openVenue(page);
  await page.route('**/api/other-reservations', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 502, body: '' }) : route.continue(),
  );
  await addOther(page, { start: '13:00', end: '15:00', label: '架空の囲碁クラブ' });
  await expect(page.getByRole('alert')).toContainText(NETWORK);
  await expect(detail(page).getByLabel(/^団体名・メモ/)).toHaveValue('架空の囲碁クラブ');
  await expect(list(page).getByRole('button', { name: /他団体/ })).toHaveCount(0);
});

test('書きかけの時に追加の種類を切り替えると確かめ、やめると書きかけが残る', async ({ page }) => {
  await page.goto('/');
  await openVenue(page);
  await startAdd(page, '他団体の予約');
  await detail(page).getByLabel(/^団体名・メモ/).fill('架空の囲碁クラブ');

  const kind = (name: string) => detail(page).getByRole('button', { name, exact: true });

  // 選択中のボタンをもう一度押しても、確認は出ず、書いた内容は残る
  let asked = 0;
  const count = (d: Dialog) => {
    asked += 1;
    void d.dismiss();
  };
  page.on('dialog', count);
  await kind('他団体の予約').click();
  await expect(detail(page).getByLabel(/^団体名・メモ/)).toHaveValue('架空の囲碁クラブ');
  expect(asked).toBe(0);
  page.off('dialog', count);

  page.once('dialog', (d) => void d.dismiss());
  await kind('施設の利用不可日').click(); // やめたので、切り替わらない
  await expect(detail(page).getByLabel(/^団体名・メモ/)).toHaveValue('架空の囲碁クラブ');
  await expect(kind('他団体の予約')).toHaveAttribute('aria-pressed', 'true');

  page.once('dialog', (d) => void d.accept());
  await kind('施設の利用不可日').click();
  await expect(kind('施設の利用不可日')).toHaveAttribute('aria-pressed', 'true');
  // 見出しは「追加するもの」の上に 1 つだけ出る
  await expect(detail(page).getByRole('heading', { name: '施設の利用不可日を記録' })).toHaveCount(1);
  const title = await detail(page).getByRole('heading', { name: '施設の利用不可日を記録' }).boundingBox();
  const buttons = await kind('施設の利用不可日').boundingBox();
  expect(title!.y).toBeLessThan(buttons!.y);
  expect(buttons!.height).toBe(36);
  await expect(detail(page).getByLabel('日付（必須）')).toBeVisible();
  await expect(detail(page).getByLabel(/^団体名・メモ/)).toHaveCount(0);
});
