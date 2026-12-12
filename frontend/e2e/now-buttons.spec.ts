// 「今日」「今月」「今年」のボタンと、空きの表の大きな日付（D-71・#162）。
import type { Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi,dayFromToday, expect, resetDb, test } from './fixtures';

const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();
/** 画面の時計を、今日の指定の時刻にする（日付は本物のまま） */
const at = async (page: Page, time: string) => {
  await page.clock.setFixedTime(new Date(`${dayFromToday(0)}T${time}:00+09:00`));
  await page.reload();
};
const full = (value: string) => {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  return `${y} 年 ${m} 月 ${d} 日（${'日月火水木金土'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`;
};

test.beforeEach(async ({ request, page }) => {
  await resetDb(request);
  await addMemberByApi(request, '架空 出田');
  await page.goto('/');
});

test('「今月」「今年」は、いまの月・年では押せず、ほかを見ると押せて戻れる', async ({ page }) => {
  for (const [name, region] of [
    ['活動', '活動の一覧'],
    ['会場', '予約の一覧'],
    ['会費', '会費'],
    ['収支', '収支'],
  ] as const) {
    await tab(page, name);
    const box = page.getByRole('region', { name: region, exact: true });
    const now = box.getByRole('button', { name: '今月', exact: true });
    await expect(now).toBeDisabled();
    await box.getByRole('button', { name: '次の月' }).click();
    await expect(now).toBeEnabled();
    await now.click();
    await expect(now).toBeDisabled();
  }

  await tab(page, 'メンバー');
  await page.getByRole('button', { name: /架空 出田/ }).click();
  const box = page.getByRole('region', { name: '参加状況' });
  const now = box.getByRole('button', { name: '今年', exact: true });
  await expect(now).toBeDisabled();
  await box.getByRole('button', { name: '前の年' }).click();
  await now.click();
  await expect(now).toBeDisabled();
});

test('空きの表は、見ている日を年月日と曜日で出し、「今日」は別の日を見ている時だけ押せる', async ({ page }) => {
  await at(page, '21:59');
  await tab(page, '会場');
  const table = page.getByTestId('day-table');
  const today = table.getByRole('button', { name: '今日', exact: true });
  await expect(table.getByText(full(dayFromToday(0)))).toBeVisible();
  await expect(table.getByText('21:59')).toBeVisible();
  await expect(today).toBeDisabled();
  await table.getByRole('button', { name: '次の日' }).click();
  await expect(table.getByText(full(dayFromToday(1)))).toBeVisible();
  await expect(table.getByText('明日のカレンダーです')).toHaveCount(0); // 自分で進めた明日には出さない
  await today.click();
  await expect(table.getByText(full(dayFromToday(0)))).toBeVisible();
});

test('22 時を過ぎると、最初の表は明日になり、明日だと書く（D-71）', async ({ page }) => {
  await at(page, '22:00');
  await tab(page, '会場');
  const table = page.getByTestId('day-table');
  await expect(table.getByText(full(dayFromToday(1)))).toBeVisible();
  await expect(table.getByText('明日のカレンダーです')).toBeVisible();
  // なぞっている途中の帯を写真に残す
  const row = table.getByRole('group', { name: /第 1 会議室の時間を選ぶ/ });
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 5 });
  await table.screenshot({ path: 'test-results/day-tomorrow-drag.png' });
  await page.mouse.up();
  await table.getByRole('button', { name: '今日', exact: true }).click();
  await expect(table.getByText('明日のカレンダーです')).toHaveCount(0);
});

test('当日は自分たちの予約ができないと分かり、追加も押せない。他団体の記録はなぞれる（D-72）', async ({ page, request }) => {
  await addActivityByApi(request, '架空の今日の会', dayFromToday(0));
  await at(page, '12:00');
  await tab(page, '会場');
  const table = page.getByTestId('day-table');
  const detail = page.getByRole('region', { name: '予約の詳細' });
  await expect(table.getByText('予約できません（当日）')).toHaveCount(4);
  await expect(table.getByRole('group', { name: /時間を選ぶ/ })).toHaveCount(0);
  await expect(table.getByTestId('day-guide')).toContainText('当日と過ぎた日は、予約できません');
  await table.screenshot({ path: 'test-results/day-today.png' });

  const activity = detail.getByLabel('活動（必須）');
  await expect(activity.locator('option', { hasText: '架空の今日の会' })).toBeAttached();
  const label = (await activity.locator('option').allTextContents()).find((t) => t.includes('架空の今日の会'))!;
  await activity.selectOption({ label });
  await expect(detail.getByText('当日と過ぎた日は、予約できません。明日以降の日にしてください')).toBeVisible();
  await expect(detail.getByRole('button', { name: '追加する' })).toBeDisabled();
  // API も断る
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number }[];
  const res = await request.post('/api/reservations', {
    data: { activityId: Number(await activity.inputValue()), roomId: rooms[0]!.id, reservedOn: dayFromToday(0), startTime: '19:00', endTime: '21:00' },
  });
  expect(res.status()).toBe(400);

  page.once('dialog', (d) => void d.accept());
  await detail.getByRole('button', { name: '他団体の予約', exact: true }).click();
  await expect(table.getByText('予約できません（当日）')).toHaveCount(0);
  await expect(table.getByRole('group', { name: /時間を選ぶ/ })).toHaveCount(4);
});
