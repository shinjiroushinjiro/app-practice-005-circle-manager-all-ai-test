// 会場予約 その 1（R-1・R-2・R-6、D-39〜D-42、#68）を、本物の画面 → API → テスト専用の DB の道で確かめる。名前・題名はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, dayFromToday, expect, resetDb, showAddPanel, test } from './fixtures';

const NETWORK = 'サーバーにつながりませんでした';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const list = (page: Page) => page.getByRole('region', { name: '予約の一覧' });
const detail = (page: Page) => page.getByRole('region', { name: '予約の詳細' });
const openVenue = (page: Page) => page.getByRole('tab', { name: '会場' }).click();

async function roomId(request: APIRequestContext, name: string): Promise<number> {
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number; name: string }[];
  const room = rooms.find((r) => r.name === name);
  if (!room) throw new Error(`部屋が無い: ${name}`);
  return room.id;
}

/** API で予約を作る。日付は今日（今月の一覧に必ず出る）。id と版を返す */
async function reserveByApi(request: APIRequestContext, activityId: number, room: number) {
  const res = await request.post('/api/reservations', {
    data: { activityId, roomId: room, reservedOn: dayFromToday(0), startTime: '19:00', endTime: '21:00' },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number; version: number };
}

async function fillNew(page: Page, activity: RegExp, room: string) {
  await showAddPanel(page);
  await detail(page).getByLabel('活動（必須）').selectOption({ label: await optionLabel(page, activity) });
  await detail(page).getByLabel('部屋（必須）').selectOption({ label: await optionLabel(page, new RegExp(room), '部屋（必須）') });
}

async function optionLabel(page: Page, pattern: RegExp, label = '活動（必須）'): Promise<string> {
  // 追加の欄は最初から出るので、選び肢が読み込まれるのを待ってから読む
  await expect(detail(page).getByLabel(label).locator('option', { hasText: pattern }).first()).toBeAttached();
  const labels = await detail(page).getByLabel(label).locator('option').allTextContents();
  const found = labels.find((l) => pattern.test(l));
  if (!found) throw new Error(`選び肢が無い: ${pattern}`);
  return found;
}

test('予約を追加すると申請中で一覧に出て、開き直しても残り、料金は 2 時間ごとに切り上がる（R-2・D-7）', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await openVenue(page);
  await expect(list(page).getByText('この月の予約・利用不可日はありません')).toBeVisible();

  await fillNew(page, /架空の読書会/, '第 1 会議室');
  // 日付・時刻は、活動の値が最初に入る
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('19:00');
  await expect(detail(page).getByLabel('終了')).toHaveValue('21:00');
  await expect(detail(page).getByText('料金: 500 円')).toBeVisible();
  await detail(page).getByLabel('終了').fill('22:00'); // 3 時間 → 4 時間分
  await expect(detail(page).getByText('料金: 1,000 円')).toBeVisible();
  await detail(page).getByLabel('終了').fill('21:00');

  await detail(page).getByRole('button', { name: '追加する' }).click();
  await expect(detail(page).getByRole('status').filter({ hasText: '保存しました' })).toBeVisible();
  await expect(detail(page).getByRole('heading', { name: /架空の読書会の予約/ })).toContainText('申請中');
  await page.screenshot({ path: 'test-results/venue-saved.png', fullPage: true });

  await page.reload();
  await openVenue(page);
  await expect(list(page).getByRole('button', { name: /第 1 会議室/ })).toContainText('申請中・500 円');
});

test('確定にでき、部屋と時刻を直すと料金が計算し直される（D-40）', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'));
  await page.goto('/');
  await openVenue(page);
  await list(page).getByRole('button', { name: /第 1 会議室/ }).click();

  await detail(page).getByRole('button', { name: '確定にする' }).click();
  await expect(detail(page).getByRole('heading', { name: /架空の読書会の予約/ })).toContainText('確定');

  await detail(page).getByLabel('部屋（必須）').selectOption({ label: await optionLabel(page, /多目的室/, '部屋（必須）') });
  await expect(detail(page).getByText('料金: 1,200 円')).toBeVisible();
  await detail(page).getByRole('button', { name: '保存' }).click();
  await expect(list(page).getByRole('button', { name: /多目的室/ })).toContainText('確定・1,200 円');
});

test('不可にすると直せなくなり、同じ活動に別の部屋の予約を作れる（R-6・D-41）', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'));
  await page.goto('/');
  await openVenue(page);
  await list(page).getByRole('button', { name: /第 1 会議室/ }).click();

  // 確認でやめると、そのまま
  page.once('dialog', (d) => void d.dismiss());
  await detail(page).getByRole('button', { name: '不可にする' }).click();
  await expect(detail(page).getByRole('heading', { name: /架空の読書会の予約/ })).toContainText('申請中');
  page.once('dialog', (d) => void d.accept());
  await detail(page).getByRole('button', { name: '不可にする' }).click();
  await expect(detail(page).getByRole('heading', { name: /架空の読書会の予約/ })).toContainText('不可');
  await expect(detail(page).getByText('不可の予約は、直せません')).toBeVisible();
  await expect(detail(page).getByLabel('部屋（必須）')).toBeDisabled();
  await expect(detail(page).getByRole('button', { name: '確定にする' })).toHaveCount(0); // 戻せない

  await fillNew(page, /架空の読書会/, '第 2 会議室');
  await expect(detail(page).getByText('有効な予約', { exact: false })).toHaveCount(0);
  await detail(page).getByRole('button', { name: '追加する' }).click();
  await expect(list(page).getByRole('button', { name: /第 2 会議室/ })).toContainText('申請中・800 円');
});

test('有効な予約がある活動を選ぶと、保存の前に気づける（D-41）', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(0));
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'));
  await page.goto('/');
  await openVenue(page);
  await fillNew(page, /架空の読書会/, '第 2 会議室');
  await expect(detail(page).getByText('もう 1 つは作れません')).toBeVisible();
  await expect(detail(page).getByRole('button', { name: '追加する' })).toBeDisabled();
});

test('入力の間違いは、送らずに欄の近くに出す', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await openVenue(page);
  // 何も押さなくても、追加の欄が出ていて、「＋ 追加」は無い（D-67・#160）
  await expect(detail(page).getByRole('heading', { name: '予約を追加' })).toBeVisible();
  await expect(list(page).getByRole('button', { name: '＋ 追加' })).toHaveCount(0);
  // 「追加するもの」と「活動」の間は詰まっている
  const kindBox = await detail(page).getByRole('button', { name: '他団体の予約', exact: true }).boundingBox();
  const labelBox = await detail(page).getByText('活動（必須）', { exact: true }).boundingBox();
  if (!kindBox || !labelBox) throw new Error('ボタンか見出しが見えない');
  expect(labelBox.y - (kindBox.y + kindBox.height)).toBeLessThan(30);
  await detail(page).getByLabel('開始（15 分ごと）').fill('19:00');
  await detail(page).getByLabel('終了').fill('18:00');
  await detail(page).getByRole('button', { name: '追加する' }).click();

  await expect(detail(page).getByText('活動を選んでください')).toBeVisible();
  await expect(detail(page).getByText('部屋を選んでください')).toBeVisible();
  await expect(detail(page).getByText('日付を入れてください')).toBeVisible();
  await expect(detail(page).getByText('終了は、開始より後にしてください')).toBeVisible();
});

test('2 つのタブで同じ予約を変えると、後の方を断り、読み直すと新しくなる（D-35 と同じ考え方）', async ({ page, context, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'));
  await page.goto('/');
  await openVenue(page);
  await list(page).getByRole('button', { name: /第 1 会議室/ }).click();
  const other = await context.newPage();
  await other.goto('/');
  await openVenue(other);
  await list(other).getByRole('button', { name: /第 1 会議室/ }).click();

  await detail(page).getByRole('button', { name: '確定にする' }).click();
  await expect(detail(page).getByRole('heading', { name: /架空の読書会の予約/ })).toContainText('確定');

  other.once('dialog', (d) => void d.accept());
  await detail(other).getByRole('button', { name: '不可にする' }).click();
  await expect(other.getByRole('alert')).toContainText('他の画面で変わりました');
  await other.getByRole('button', { name: '読み直す' }).click();
  await expect(detail(other).getByRole('heading', { name: /架空の読書会の予約/ })).toContainText('確定');
});

test('通信が切れたら、保存できたように見せず、入力を残す', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await page.goto('/');
  await openVenue(page);
  await fillNew(page, /架空の読書会/, '第 1 会議室');
  await page.route('**/api/reservations', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 502, body: '' }) : route.continue(),
  );
  await detail(page).getByRole('button', { name: '追加する' }).click();

  await expect(page.getByRole('alert')).toContainText(NETWORK);
  await expect(detail(page).getByLabel('部屋（必須）')).toHaveValue(/\d+/);
  await expect(detail(page).getByText('保存していない変更があります')).toBeVisible();
  await expect(detail(page).getByRole('button', { name: '追加する' })).toHaveClass(/warn/); // 書きかけの間、保存は橙（#111）
  await page.screenshot({ path: 'test-results/venue-dirty.png', fullPage: true });
});

test('書きかけがある時に別の予約を選ぶと確かめ、やめると書きかけが残る', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'));
  await page.goto('/');
  await openVenue(page);
  await list(page).getByRole('button', { name: /第 1 会議室/ }).click();
  await detail(page).getByLabel('開始（15 分ごと）').fill('20:00');

  page.once('dialog', (d) => void d.dismiss());
  await list(page).getByRole('button', { name: '＋ 追加' }).click();
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('20:00');
  await expect(detail(page).getByRole('heading', { name: /架空の読書会の予約/ })).toBeVisible();
});

test('活動の詳細の「会場」の箱に、予約の様子が出て、会場のタブでその予約が開く', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(0));
  await page.goto('/');
  const box = page.getByRole('region', { name: /^会場/ });
  await expect(box.locator('summary')).toContainText('予約はまだありません');

  await reserveByApi(request, a, await roomId(request, '第 1 会議室'));
  await page.reload();
  await expect(box.locator('summary')).toContainText('第 1 会議室 申請中 500 円');
  await box.locator('summary').click();
  await box.getByRole('button', { name: '会場のタブで開く' }).click();
  await expect(detail(page).getByRole('heading', { name: /架空の読書会の予約/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: '会場' })).toHaveAttribute('aria-selected', 'true');
});

test('予約が無い活動の「会場のタブで開く」は、その活動を選んだ追加の欄を開く', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(0));
  await page.goto('/');
  const box = page.getByRole('region', { name: /^会場/ });
  await box.locator('summary').click();
  await box.getByRole('button', { name: '会場のタブで開く' }).click();
  await expect(detail(page).getByRole('heading', { name: '予約を追加' })).toBeVisible();
  await expect(detail(page).getByLabel('活動（必須）')).toHaveValue(/\d+/);
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('19:00');
});

test('会場のタブに書きかけがある時、活動の箱から移ると確かめ、やめると書きかけが残る', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(0));
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'));
  await page.goto('/');
  await openVenue(page);
  await list(page).getByRole('button', { name: /第 1 会議室/ }).click();
  await detail(page).getByLabel('開始（15 分ごと）').fill('20:00');
  await page.getByRole('tab', { name: '活動' }).click();
  const box = page.getByRole('region', { name: /^会場/ });
  await box.locator('summary').click();
  page.once('dialog', (d) => void d.dismiss());
  await box.getByRole('button', { name: '会場のタブで開く' }).click();
  await expect(detail(page).getByLabel('開始（15 分ごと）')).toHaveValue('20:00');
});

test('活動を中止にしたのに有効な予約が残っていると、会場の箱が知らせる（D-9）', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の読書会', dayFromToday(3));
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'));
  await page.goto('/');
  page.once('dialog', (d) => void d.accept()); // 中止にする時の確認
  await page.getByRole('button', { name: '中止にする' }).click();
  await expect(page.getByText('予約を「キャンセル」にしてください')).toBeVisible();
});

test('予約がある活動は消せない（D-42）', async ({ page, request }) => {
  const a = await addActivityByApi(request, '架空の消したい会', dayFromToday(3));
  await reserveByApi(request, a, await roomId(request, '第 1 会議室'));
  await page.goto('/');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'この活動を消す' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '予約があるので消せません' })).toBeVisible();
  // 活動の一覧に残っている（帯にも、申請中の予約として同じ題名が出るので、一覧の中で探す）
  await expect(page.getByRole('region', { name: '活動の一覧' }).getByRole('button', { name: /架空の消したい会/ })).toBeVisible();
});
