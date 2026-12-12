// 位置そろえ・会場の追加の欄・色（D-69・#162）。名前はすべて架空。
import type { Locator, Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';

async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error('見えない');
  return box;
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

test('活動の出欠の表は、「まだ」と「未払い」で「受け取る」の位置が同じ', async ({ page, request }) => {
  // 前に出席した人は未払い、今日入った人は「まだ」になる（同じ月にするため、活動は今日と今日の会）
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addMemberByApi(request, '架空 新田', dayFromToday(0));
  const yesterday = dayFromToday(-1);
  test.skip(yesterday.slice(0, 7) !== dayFromToday(0).slice(0, 7), '1 日は、前の日が前の月になる');
  await addActivityByApi(request, '架空の昨日の会', yesterday);
  await addActivityByApi(request, '架空の今日の会', dayFromToday(0));
  await page.goto('/');
  const detail = page.getByRole('region', { name: '活動の詳細' });
  await page.getByRole('region', { name: '活動の一覧' }).getByRole('button', { name: /架空の今日の会/ }).click();
  await expect(detail.getByText('未払い', { exact: true })).toBeVisible();
  await expect(detail.getByText('まだ', { exact: true })).toBeVisible();
  const buttons = detail.getByRole('button', { name: /の会費を受け取る$/ });
  await expect(buttons).toHaveCount(2);
  expect((await boxOf(buttons.nth(0))).x).toBe((await boxOf(buttons.nth(1))).x);
});

test('メンバーの詳細は上が空かず、書きかけの知らせが出ても欄がずれない・重ならない', async ({ page, request }) => {
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/');
  await tab(page, 'メンバー');
  await page.getByRole('region', { name: 'メンバーの一覧' }).getByRole('button', { name: /架空 出田/ }).click();
  const detail = page.getByRole('region', { name: 'メンバーの詳細' });
  const name = detail.getByLabel('名前（必須、50 文字まで）');
  const before = await boxOf(name);
  expect(before.y - (await boxOf(detail)).y).toBeLessThan(60);
  await name.fill('架空 出田 直し');
  const note = await boxOf(detail.getByText('保存していない変更があります'));
  const after = await boxOf(name);
  expect(after.y).toBe(before.y);
  expect(note.x).toBeGreaterThan(after.x + after.width); // 名前の欄の右にあり、重ならない
});

test('長く欠席の人は、一覧の行全体がピンク', async ({ page, request }) => {
  await addMemberByApi(request, '架空 遠野', dayFromToday(-90));
  await page.goto('/');
  await tab(page, 'メンバー');
  await expect(page.getByRole('button', { name: /架空 遠野/ })).toHaveCSS('background-color', 'rgb(251, 217, 238)');
});

test('収支の未払いの説明は、数字の次の行に「※」で出る', async ({ page, request }) => {
  const res = await request.post('/api/opening-balance', { data: { startMonth: dayFromToday(0).slice(0, 7), amount: 0 } });
  expect(res.status()).toBe(201);
  await page.goto('/');
  await tab(page, '収支');
  const unpaid = page.getByLabel('まだ受け取っていない会費');
  const amount = await boxOf(unpaid.locator('b'));
  const note = await boxOf(unpaid.getByText(/^※ /));
  expect(note.y).toBeGreaterThanOrEqual(amount.y + amount.height - 1);
});

for (const width of [1280, 1024]) {
  test(`会場の追加の欄: 開始と終了は横に並び、部屋の色は欄の中に出る（幅 ${width}px）`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await tab(page, '会場');
    const detail = page.getByRole('region', { name: '予約の詳細' });
    for (const kind of ['自分たちの活動の予約', '他団体の予約']) {
      await detail.getByRole('button', { name: kind }).click();
      const start = await boxOf(detail.getByLabel('開始（15 分ごと）'));
      const end = await boxOf(detail.getByLabel('終了'));
      expect(end.y).toBe(start.y);
      const room = detail.getByLabel('部屋（必須）');
      await room.selectOption({ index: 1 });
      const dot = await boxOf(detail.locator('.room-select .room-dot'));
      const select = await boxOf(room);
      expect(dot.x).toBeGreaterThan(select.x);
      expect(dot.y).toBeGreaterThan(select.y);
      expect(dot.y + dot.height).toBeLessThan(select.y + select.height);
      // 次の種類へ移るために、書いた内容を消す
      page.once('dialog', (d) => void d.accept());
      await detail.getByRole('button', { name: 'リセット' }).click();
    }
  });
}

test('活動の「編集」はタイトルの横にあり、長いタイトルでも横に付く', async ({ page, request }) => {
  await addActivityByApi(request, `架空の${'とても長い名前の'.repeat(5)}会`, dayFromToday(0));
  await page.goto('/');
  const detail = page.getByRole('region', { name: '活動の詳細' });
  const title = await boxOf(detail.getByRole('heading', { level: 2 }));
  const edit = await boxOf(detail.getByRole('button', { name: '編集' }));
  expect(edit.x).toBeGreaterThanOrEqual(title.x + title.width);
  expect(edit.y).toBeLessThan(title.y + title.height);
  expect(edit.y + edit.height).toBeGreaterThan(title.y);
});

test('会場で予約を追加すると、少し見せてから追加の欄へ戻る。触っている間は戻らない', async ({ page }) => {
  await page.goto('/');
  await tab(page, '会場');
  const detail = page.getByRole('region', { name: '予約の詳細' });
  const add = async (days: number) => {
    await detail.getByRole('button', { name: '他団体の予約' }).click();
    await detail.getByLabel('部屋（必須）').selectOption({ index: 1 });
    await detail.getByLabel('日付（必須）').fill(dayFromToday(days));
    await detail.getByLabel('開始（15 分ごと）').fill('10:00');
    await detail.getByLabel('終了').fill('12:00');
    await detail.getByRole('button', { name: '追加する' }).click();
    await expect(detail.getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();
  };
  await add(0);
  await expect(detail.getByText(/^追加しました: /)).toBeVisible(); // 何もしなければ戻る
  await expect(detail.getByLabel('日付（必須）')).toHaveValue('');
  await expect(detail.getByRole('button', { name: '他団体の予約' })).toHaveAttribute('aria-pressed', 'true');

  await add(1);
  await detail.getByRole('heading', { name: '他団体の予約の記録' }).click();
  await page.waitForTimeout(3500); // 戻る時間（2.5 秒）を過ぎても、戻らないことを確かめる
  await expect(detail.getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();

  // 左の一覧の、いま開いている行を押して読んでいる時も、戻らない
  await page.getByRole('region', { name: '予約の一覧' }).getByRole('button', { name: '＋ 追加' }).click();
  await add(2);
  await page.getByRole('region', { name: '予約の一覧' }).locator('[aria-current="true"]').click();
  await page.waitForTimeout(3500);
  await expect(detail.getByRole('heading', { name: '他団体の予約の記録' })).toBeVisible();
});

test('他団体の予約と重なる時間は、予約できない', async ({ page, request }) => {
  await addActivityByApi(request, '架空の読書会', dayFromToday(1)); // 当日は予約できない（D-72）
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number }[];
  const other = await request.post('/api/other-reservations', {
    data: { roomId: rooms[0]?.id, reservedOn: dayFromToday(1), startTime: '18:00', endTime: '20:00', label: '架空の囲碁クラブ' },
  });
  expect(other.status()).toBe(201);
  await page.goto('/');
  await tab(page, '会場');
  const detail = page.getByRole('region', { name: '予約の詳細' });
  await detail.getByLabel('活動（必須）').selectOption({ index: 1 });
  await detail.getByLabel('部屋（必須）').selectOption(String(rooms[0]?.id));
  await expect(detail.getByText('この時間は予約できません（時間か部屋を変えてください）')).toBeVisible();
  await expect(detail.getByRole('button', { name: '追加する' })).toBeDisabled();
  await detail.getByLabel('開始（15 分ごと）').fill('20:00');
  await detail.getByLabel('終了').fill('21:00');
  await expect(detail.getByRole('button', { name: '追加する' })).toBeEnabled();
});

test('会場の追加の欄の「リセット」は、確かめてから、書いた内容を消す（3 種類とも）', async ({ page }) => {
  await page.goto('/');
  await tab(page, '会場');
  const detail = page.getByRole('region', { name: '予約の詳細' });
  const reset = detail.getByRole('button', { name: 'リセット' });
  for (const kind of ['自分たちの活動の予約', '他団体の予約', '施設の利用不可日']) {
    await detail.getByRole('button', { name: kind }).click();
    await expect(reset).toBeDisabled();
    const date = detail.getByLabel('日付（必須）');
    await date.fill(dayFromToday(3));
    await expect(detail.getByText('保存していない変更があります')).toBeVisible();

    page.once('dialog', (d) => void d.dismiss());
    await reset.click();
    await expect(date).toHaveValue(dayFromToday(3)); // やめたら、残る

    page.once('dialog', (d) => void d.accept());
    await reset.click();
    await expect(date).toHaveValue('');
    await expect(detail.getByText('保存していない変更があります')).toBeHidden();
    await expect(detail.getByRole('button', { name: kind })).toHaveAttribute('aria-pressed', 'true'); // 同じ種類のまま
  }
});
