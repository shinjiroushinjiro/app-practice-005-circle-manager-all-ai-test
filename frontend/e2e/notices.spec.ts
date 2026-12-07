// 「気をつけること」の帯（H-2）を、本物の画面 → API → テスト専用の DB の道で確かめる（#41）。名前はすべて架空。
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';
import type { Page } from '@playwright/test';

const bar = (page: Page) => page.getByRole('region', { name: '気をつけること' });

/** 先月（2026-11 の形）と、その見出し（2026 年 11 月） */
function lastMonth(): { month: string; label: string } {
  const [y, m] = dayFromToday(0).split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 2, 10));
  return { month: d.toISOString().slice(0, 7), label: `${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月` };
}

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

test('気をつけることが無ければ「今はありません」', async ({ page }) => {
  await page.goto('/');
  await expect(bar(page)).toContainText('今はありません');
});

test('先月の未払いを出し、押すと会費のタブのその月を開く。記録すると帯から消える', async ({ page, request }) => {
  const lm = lastMonth();
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', `${lm.month}-10`);

  await page.goto('/');
  const item = bar(page).getByRole('button', { name: `${lm.label}の会費の未払い 1 人 ＝ 3,000 円` }); // 合計金額も（添削 B3）
  await expect(item).toBeVisible();
  await page.screenshot({ path: 'test-results/notice-bar.png', fullPage: true });

  // 会費のタブを今月で開いていても、押すと先月へ移る
  await page.getByRole('tab', { name: '会費' }).click();
  await page.getByRole('tab', { name: '活動' }).click();
  await item.click();
  const fees = page.getByRole('region', { name: '会費' });
  await expect(page.getByRole('tab', { name: '会費' })).toHaveAttribute('aria-selected', 'true');
  await expect(fees.getByRole('heading', { name: `${lm.label}の会費` })).toBeVisible();

  // 受け取りを記録すると、帯を読み直して消える
  await fees.getByRole('button', { name: '架空 出田 さんの会費を受け取る' }).click();
  await fees.getByRole('button', { name: '3,000 円 を記録する' }).click();
  await expect(bar(page)).toContainText('今はありません');
});

test('「一覧」を押すとカードが開き、知らせが縦に並ぶ。行を押すと移り、Esc・もう一度押すと閉じる（確認の依頼）', async ({ page, request }) => {
  const lm = lastMonth();
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', `${lm.month}-10`);
  const soon = await addActivityByApi(request, '架空の次の読書会', dayFromToday(3));
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number }[];
  const res = await request.post('/api/reservations', {
    data: { activityId: soon, roomId: rooms[0]?.id, reservedOn: dayFromToday(3), startTime: '19:00', endTime: '21:00' },
  });
  expect(res.status()).toBe(201);

  await page.goto('/');
  const toggle = bar(page).getByRole('button', { name: /^一覧/ }); // 開くと「一覧を閉じる」に変わる
  await expect(toggle).toContainText('一覧（2 件）');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(bar(page).getByRole('region', { name: '気をつけることの一覧' })).toHaveCount(0);

  await toggle.click();
  const card = bar(page).getByRole('region', { name: '気をつけることの一覧' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(card.getByRole('listitem')).toHaveCount(2);
  await expect(card).toContainText(`${lm.label}の会費の未払い 1 人 ＝ 3,000 円`);
  await expect(card).toContainText('申請中の予約 1 件');
  await page.screenshot({ path: 'test-results/notice-list.png', fullPage: true });

  // Esc で閉じる
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(toggle).toBeFocused(); // キーボードの位置が、ページの先頭へ飛ばない

  // 開いたまま別のタブへ移っても、カードは残らない
  await toggle.click();
  await expect(card).toBeVisible();
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await expect(card).toHaveCount(0);

  // もう一度開き、行を押すと、帯と同じ所へ移って閉じる
  await toggle.click();
  await card.getByRole('button', { name: /会費の未払い/ }).click();
  await expect(page.getByRole('tab', { name: '会費' })).toHaveAttribute('aria-selected', 'true');
  await expect(card).toHaveCount(0);
});

test('他の画面で記録されたら、タブを移った時に帯を読み直す', async ({ page, request }) => {
  const lm = lastMonth();
  const id = await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', `${lm.month}-10`);
  await page.goto('/');
  await expect(bar(page)).toContainText('未払い 1 人');

  const res = await request.post('/api/fees/payments', {
    data: { memberId: id, targetMonth: lm.month, receivedOn: dayFromToday(0), feeVersion: 0 },
  });
  expect(res.status()).toBe(201);
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await expect(bar(page)).toContainText('今はありません');
});

test('会費のタブで同じ月を開いていても、帯を押すと表を読み直す（帯と表の数をそろえる）', async ({ page, request }) => {
  const lm = lastMonth();
  const id = await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', `${lm.month}-10`);
  const paid = await request.post('/api/fees/payments', {
    data: { memberId: id, targetMonth: lm.month, receivedOn: dayFromToday(0), feeVersion: 0 },
  });
  expect(paid.status()).toBe(201);

  await page.goto('/');
  await page.getByRole('tab', { name: '会費' }).click();
  const fees = page.getByRole('region', { name: '会費' });
  await fees.getByRole('button', { name: '前の月' }).click();
  await expect(fees.getByRole('row', { name: /架空 出田/ })).toContainText('払い済み');

  // 別のウィンドウで取り消した（ここでは API で）→ ウィンドウに戻ると帯が読み直す
  const list = (await (await request.get(`/api/fees/payments?memberId=${id}`)).json()) as { id: number }[];
  expect((await request.delete(`/api/fees/payments/${list[0]!.id}?memberId=${id}`)).status()).toBe(204);
  await page.evaluate("window.dispatchEvent(new Event('focus'))"); // ページの中で動かす（テストの型にブラウザーの window は無い）
  await bar(page).getByRole('button', { name: `${lm.label}の会費の未払い 1 人` }).click();
  await expect(fees.getByRole('row', { name: /架空 出田/ })).toContainText('未払い');
});

test('知らない種類の知らせは出さない', async ({ page }) => {
  await page.route('**/api/notices', (route) =>
    route.fulfill({
      json: {
        asOf: dayFromToday(0),
        items: [
          { kind: 'TASK_DUE', month: '2026-12', count: 3 },
          { kind: 'UNPAID_FEES', month: '2026-11', count: 2 },
        ],
      },
    }),
  );
  await page.goto('/');
  // 知らせの 1 つ + 「一覧」のボタン。知らない種類は、帯にも、一覧の件数にも入らない
  await expect(bar(page).getByRole('button')).toHaveCount(2);
  await expect(bar(page).getByRole('button', { name: /^一覧/ })).toContainText('一覧（1 件）');
  await expect(bar(page)).toContainText('2026 年 11 月の会費の未払い 2 人');
  await expect(bar(page)).not.toContainText('円'); // 金額が返らなくても、壊れずに人数だけ出す
});

test('読み直しに失敗しても、前に読んだ知らせは消さない', async ({ page, request }) => {
  const lm = lastMonth();
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会', `${lm.month}-10`);
  await page.goto('/');
  await expect(bar(page)).toContainText('未払い 1 人');
  await page.route('**/api/notices', (route) => route.abort('connectionrefused'));
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await expect(bar(page)).toContainText('新しい内容を読み込めませんでした');
  await expect(bar(page)).toContainText('未払い 1 人');
});

test('読み込めなかったら知らせ、もう一度読み込める',async ({ page }) => {
  await page.route('**/api/notices', (route) => route.abort('connectionrefused'));
  await page.goto('/');
  await expect(bar(page)).toContainText('読み込めませんでした');
  await page.unroute('**/api/notices');
  await bar(page).getByRole('button', { name: 'もう一度読み込む' }).click();
  await expect(bar(page)).toContainText('今はありません');
});
