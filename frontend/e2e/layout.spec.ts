// 画面の幅と配置（D-68・#162）。広い画面では中身を中央にまとめ、左の一覧を広げる。名前はすべて架空。
import type { Locator, Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';

async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error('見えない');
  return box;
}

/** 左右の余白がそろっている（中央にある） */
async function expectCentered(target: Locator, width: number) {
  const box = await boxOf(target);
  expect(Math.abs(box.x - (width - box.x - box.width))).toBeLessThanOrEqual(2);
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();

test.beforeEach(async ({ request, page }) => {
  await resetDb(request);
  await addMemberByApi(request, '架空 出田');
  await addActivityByApi(request, '架空の次の読書会', dayFromToday(0));
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto('/');
});

test('広い画面では、中身を中央にまとめ、左の一覧を広げる', async ({ page }) => {
  const list = page.getByRole('region', { name: '活動の一覧' });
  const detail = page.getByRole('region', { name: '活動の詳細' });
  const listBox = await boxOf(list);
  const detailBox = await boxOf(detail);
  expect(listBox.width).toBeGreaterThanOrEqual(430);
  expect(detailBox.x + detailBox.width - listBox.x).toBeLessThanOrEqual(1260);
  expect(Math.abs(listBox.x - (1920 - detailBox.x - detailBox.width))).toBeLessThanOrEqual(2);
  // 上の帯の中身も、本文と同じ左端
  expect(Math.abs((await boxOf(page.getByRole('heading', { level: 1 }))).x - listBox.x)).toBeLessThanOrEqual(2);
});

test('会費の表と収支は、中央に置く', async ({ page }) => {
  await tab(page, '会費');
  const fees = page.getByRole('region', { name: '会費' });
  await expect(fees.getByRole('table')).toBeVisible();
  await expectCentered(fees, 1920);
  await expectCentered(fees.getByRole('table'), 1920);
  expect((await boxOf(fees.getByRole('table'))).width).toBeLessThan(700);

  await tab(page, '収支');
  const balance = page.getByRole('region', { name: '収支', exact: true });
  await expectCentered(balance, 1920);
  expect((await boxOf(balance)).width).toBeLessThanOrEqual(1100);
});

test('「一覧（N 件）」は、「気をつけること」と同じ行にある', async ({ page, request }) => {
  const past = await addActivityByApi(request, '架空の準備の会', dayFromToday(1));
  await request.post(`/api/activities/${past}/tasks`, { data: { content: '鍵を借りる' } });
  await page.reload();
  const bar = page.getByRole('region', { name: '気をつけること', exact: true });
  const label = await boxOf(bar.getByText('気をつけること:'));
  const toggle = await boxOf(bar.getByRole('button', { name: /^一覧（/ }));
  expect(toggle.y).toBeLessThan(label.y + label.height);
  expect(toggle.y + toggle.height).toBeGreaterThan(label.y);
});
