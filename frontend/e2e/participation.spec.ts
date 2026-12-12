// 参加状況（A-8）と最後に出席した日（M-4）を、本物の画面 → API → テスト専用の DB の道で確かめる（D-19〜D-21、#32）。
// 名前はすべて架空。
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';

const list = (page: Page) => page.getByRole('region', { name: 'メンバーの一覧' });
const box = (page: Page) => page.getByRole('region', { name: '参加状況' });

async function markAbsent(request: APIRequestContext, activityId: number, memberId: number) {
  const res = await request.put(`/api/activities/${activityId}/attendances/${memberId}`, { data: { absent: true } });
  expect(res.status()).toBe(200);
}

const slash = (date: string) => date.replaceAll('-', '/');

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

test('最後の出席を一覧に出し、長く休んでいる在籍の人だけ「長く欠席」の札を付ける', async ({ page, request }) => {
  const away = await addMemberByApi(request, '架空 遠野', dayFromToday(-90));
  await addMemberByApi(request, '架空 近藤', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会（前）', dayFromToday(-40));
  const recent = await addActivityByApi(request, '架空の読書会（後）', dayFromToday(-3));
  await markAbsent(request, recent, away); // 遠野さんは 3 日前に欠席 → 最後の出席は 40 日前

  await page.goto('/');
  await page.getByRole('tab', { name: 'メンバー' }).click();

  const awayRow = list(page).getByRole('button', { name: /架空 遠野/ });
  const nearRow = list(page).getByRole('button', { name: /架空 近藤/ });
  await expect(awayRow).toContainText(slash(dayFromToday(-40)));
  await expect(awayRow.locator('.warn-cell')).toHaveCount(1);
  await expect(awayRow).toContainText('30 日以上、出席していません'); // 色だけでなく、読み上げの文もある
  await expect(nearRow).toContainText(slash(dayFromToday(-3)));
  await expect(nearRow.locator('.warn-cell')).toHaveCount(0);

  await awayRow.click();
  await expect(box(page)).toContainText(`最後の出席: ${slash(dayFromToday(-40))}`);
  await expect(box(page)).toContainText('30 日以上、出席していません');
  // 行と帯はピンク（休止の行の黄色と区別する。D-67・D-69）。札は、ピンクの行の上で白地にする
  await expect(awayRow).toHaveClass(/long-absent/);
  await expect(nearRow).not.toHaveClass(/long-absent/);
  await expect(awayRow.locator('.warn-cell')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(box(page).locator('.warn-line')).toHaveCSS('background-color', 'rgb(251, 217, 238)');
  await page.screenshot({ path: 'test-results/participation-away.png', fullPage: true });
});

test('参加状況は年ごとに、出席回数／対象回数で見せる（中止と今日から先は数えない）', async ({ page, request }) => {
  const lastYear = Number(dayFromToday(0).slice(0, 4)) - 1;
  const m = await addMemberByApi(request, '架空 一郎', `${lastYear - 1}-01-01`);
  await addActivityByApi(request, '架空の読書会 1', `${lastYear}-03-05`);
  const absent = await addActivityByApi(request, '架空の読書会 2', `${lastYear}-03-12`);
  const cancelled = await addActivityByApi(request, '架空の読書会 3', `${lastYear}-03-19`);
  await addActivityByApi(request, '架空の読書会 4', `${lastYear}-11-02`);
  await markAbsent(request, absent, m);
  const detail = (await (await request.get(`/api/activities/${cancelled}`)).json()) as { activity: { version: number } };
  const res = await request.put(`/api/activities/${cancelled}/cancelled`, {
    data: { cancelled: true, version: detail.activity.version },
  });
  expect(res.status()).toBe(200);
  await addActivityByApi(request, '架空の読書会 今日', dayFromToday(0));

  await page.goto('/');
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await list(page).getByRole('button', { name: /架空 一郎/ }).click();

  // 今年: 今日の活動はまだ数えない
  await expect(box(page).getByRole('cell').last()).toHaveText('0/0');

  await box(page).getByRole('button', { name: '前の年' }).click();
  await expect(box(page)).toContainText(`${lastYear} 年`);
  const cells = box(page).getByRole('cell');
  await expect(cells.nth(2)).toHaveText('1/2'); // 3 月: 出席 1・欠席 1・中止は数えない
  await expect(cells.nth(10)).toHaveText('1/1'); // 11 月
  await expect(cells.nth(0)).toHaveText('—');
  await expect(cells.last()).toHaveText('2/3');
  // 6 か月ずつ 2 段（見出しは 1〜6 月・7〜12 月）と、年の合計の行（添削 B2）
  await expect(box(page).getByRole('columnheader')).toHaveText(['1 月', '2 月', '3 月', '4 月', '5 月', '6 月', '7 月', '8 月', '9 月', '10 月', '11 月', '12 月']);
  await expect(box(page).getByRole('rowheader')).toHaveText(`${lastYear} 年の合計`);
  // 表は横に広げず、左に詰める（#158）
  const tableBox = await box(page).getByRole('table').boundingBox();
  const boxBox = await box(page).boundingBox();
  if (!tableBox || !boxBox) throw new Error('表が見えない');
  expect(tableBox.width).toBeLessThan(boxBox.width * 0.75);
  await page.screenshot({ path: 'test-results/participation-year.png', fullPage: true });
});

test('活動のタブで欠席にしてから戻ると、最後の出席・長く欠席の札・参加状況が新しくなる', async ({ page, request }) => {
  const m = await addMemberByApi(request, '架空 戻里', dayFromToday(-90));
  await addActivityByApi(request, '架空の読書会（前）', dayFromToday(-40));
  const recent = await addActivityByApi(request, '架空の読書会（後）', dayFromToday(-3));

  await page.goto('/');
  await page.getByRole('tab', { name: 'メンバー' }).click();
  const row = list(page).getByRole('button', { name: /架空 戻里/ });
  await row.click();
  await expect(row).toContainText(slash(dayFromToday(-3)));
  await expect(box(page)).toContainText(`最後の出席: ${slash(dayFromToday(-3))}`);

  // 活動のタブを開いている間に、欠席が付いた（ここでは API で付ける）
  await page.getByRole('tab', { name: '活動' }).click();
  await markAbsent(request, recent, m);
  await page.getByRole('tab', { name: 'メンバー' }).click();

  await expect(row).toContainText(slash(dayFromToday(-40)));
  await expect(row.locator('.warn-cell')).toHaveCount(1);
  await expect(box(page)).toContainText(`最後の出席: ${slash(dayFromToday(-40))}`);
  await expect(box(page)).toContainText('30 日以上、出席していません');
});
