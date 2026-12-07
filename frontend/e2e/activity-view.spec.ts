// 活動の詳細は読むだけで表示し、「編集」から直す（#135）。名前・題名はすべて架空。
import { addActivityByApi, dayFromToday, expect, resetDb, test } from './fixtures';
import type { Page } from '@playwright/test';

const detail = (page: Page) => page.getByRole('region', { name: '活動の詳細' });

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

test('開いた活動は文字で表示し、「編集」で入力欄になり、保存すると文字に戻る', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(2));
  await page.goto('/');
  const view = detail(page).locator('.activity-view');
  await expect(view).toContainText('架空の読書会');
  await expect(view.locator('dt')).toHaveText(['日付', '時間', '種類', '題名', '内容']);
  await expect(view).toContainText('19:00〜21:00');
  await expect(detail(page).getByLabel(/^題名/)).toHaveCount(0);
  await expect(detail(page).getByRole('button', { name: '保存' })).toHaveCount(0);

  await detail(page).getByRole('button', { name: '編集' }).click();
  await expect(detail(page).getByLabel('日付（必須）')).toBeFocused();
  await detail(page).getByLabel(/^題名/).fill('架空の読書会（改）');
  await detail(page).getByLabel(/^内容/).fill('架空の本を読む\n2 行目');
  await detail(page).getByRole('button', { name: '保存' }).click();

  await expect(detail(page).getByRole('status')).toHaveText('保存しました');
  await expect(view).toContainText('架空の読書会（改）');
  await expect(view).toContainText('2 行目');
  await expect(detail(page).getByLabel(/^題名/)).toHaveCount(0);
});

test('「やめる」は、書きかけがあれば確かめる。捨てると元の内容に戻る', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(2));
  await page.goto('/');
  await detail(page).getByRole('button', { name: '編集' }).click();
  await detail(page).getByLabel(/^題名/).fill('書きかけの題名');

  page.once('dialog', (d) => void d.dismiss());
  await detail(page).getByRole('button', { name: 'やめる' }).click();
  await expect(detail(page).getByLabel(/^題名/)).toHaveValue('書きかけの題名');

  page.once('dialog', (d) => void d.accept());
  await detail(page).getByRole('button', { name: 'やめる' }).click();
  await expect(detail(page).locator('.activity-view')).toContainText('架空の読書会');
  await expect(detail(page).locator('.activity-view')).not.toContainText('書きかけ');

  await detail(page).getByRole('button', { name: '編集' }).click();
  await expect(detail(page).getByLabel(/^題名/)).toHaveValue('架空の読書会');
});

test('保存を断られた後に「やめる」を押すと、古い内容を残さず、読み直した内容を見せる', async ({ page, context, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(2));
  await page.goto('/');
  await detail(page).getByRole('button', { name: '編集' }).click();
  await detail(page).getByLabel(/^内容/).fill('古いタブで書いた内容');

  const other = await context.newPage();
  await other.goto('/');
  await detail(other).getByRole('button', { name: '編集' }).click();
  await detail(other).getByLabel(/^題名/).fill('架空の読書会（他のタブで改名）');
  await detail(other).getByRole('button', { name: '保存' }).click();
  await expect(detail(other).getByRole('status')).toHaveText('保存しました');

  await detail(page).getByRole('button', { name: '保存' }).click();
  await expect(detail(page).getByRole('alert')).toContainText('他の画面で変わりました');
  page.once('dialog', (d) => void d.accept());
  await detail(page).getByRole('button', { name: 'やめる' }).click();
  await expect(detail(page).locator('.activity-view')).toContainText('架空の読書会（他のタブで改名）');
  await expect(detail(page).getByRole('alert')).toHaveCount(0);
});

test('キーボードで「保存」「やめる」を押した後は、「編集」ボタンに戻る', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(2));
  await page.goto('/');
  const edit = detail(page).getByRole('button', { name: '編集' });
  await edit.press('Enter');
  await detail(page).getByRole('button', { name: 'やめる' }).press('Enter');
  await expect(edit).toBeFocused();

  await edit.press('Enter');
  await detail(page).getByLabel(/^題名/).fill('架空の読書会（改）');
  await detail(page).getByRole('button', { name: '保存' }).press('Enter');
  await expect(detail(page).getByRole('status')).toHaveText('保存しました');
  await expect(edit).toBeFocused();
});

test('長い題名と内容でも、1024px の枠に収まる', async ({ page, request }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await addActivityByApi(request, `架空${'長'.repeat(98)}`, dayFromToday(2));
  await page.goto('/');
  await detail(page).getByRole('button', { name: '編集' }).click();
  await detail(page).getByLabel(/^内容/).fill(`${'a'.repeat(200)}\n${'長'.repeat(100)}`);
  await detail(page).getByRole('button', { name: '保存' }).click();
  const view = detail(page).locator('.activity-view');
  await expect(view).toBeVisible();

  expect(await page.locator(':root').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(1024);
  expect(await view.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/activity-view-1024.png', fullPage: true });
});
