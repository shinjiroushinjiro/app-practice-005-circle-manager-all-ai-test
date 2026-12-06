// 上のタブを、キーボードでも標準どおりに使えるか確かめる（要件定義書 2.11「キーボードでも主な操作ができる」、#46）。
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const tab = (page: Page, name: string) => page.getByRole('tab', { name });

test('矢印キー・Home・End でタブを切り替え、入力の位置も動く', async ({ page }) => {
  await page.goto('/');
  await tab(page, '活動').focus();

  await page.keyboard.press('ArrowRight');
  await expect(tab(page, 'メンバー')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'メンバー')).toBeFocused();

  await page.keyboard.press('End');
  await expect(tab(page, '収支')).toHaveAttribute('aria-selected', 'true');

  // 端からさらに右へ進むと、反対の端（活動）へ回る
  await page.keyboard.press('ArrowRight');
  await expect(tab(page, '活動')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(tab(page, '収支')).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('Home');
  await expect(tab(page, '活動')).toHaveAttribute('aria-selected', 'true');
});

test('選んでいるタブだけが Tab キーで止まり、タブの並びは navigation として探されない', async ({ page }) => {
  await page.goto('/');
  await expect(tab(page, '活動')).toHaveAttribute('tabindex', '0');
  await expect(tab(page, '会費')).toHaveAttribute('tabindex', '-1');
  await expect(page.getByRole('tablist', { name: '画面の切り替え' })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
});
