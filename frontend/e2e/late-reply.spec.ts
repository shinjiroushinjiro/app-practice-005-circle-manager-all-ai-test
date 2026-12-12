// 会場以外のタブで、送った返事が遅い間に別の物へ移る場面（#149。会場は venue-slow.spec.ts）。名前・題名はすべて架空。
import type { APIRequestContext, Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi, dayFromToday, expect, hold, resetDb, test } from './fixtures';

test.beforeEach(async ({ request, page }) => {
  await resetDb(request);
  page.on('dialog', (d) => void d.accept()); // 「捨てて移りますか」などは、すべて進める
});

const members = (page: Page) => page.getByRole('region', { name: 'メンバーの一覧' });
const member = (page: Page) => page.getByRole('region', { name: 'メンバーの詳細' });
const activity = (page: Page) => page.getByRole('region', { name: '活動の詳細' });
const notices = (page: Page) => page.getByRole('region', { name: '気をつけること' });

async function openTwoMembers(page: Page, request: APIRequestContext) {
  await addMemberByApi(request, '架空 出田');
  await addMemberByApi(request, '架空 入江');
  await page.goto('/');
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await members(page).getByRole('button', { name: /架空 出田/ }).click();
}

/** 後の人を開いたまま、欄と見出しがその人のままか */
async function expectSecondMember(page: Page) {
  await expect(member(page).getByRole('heading', { level: 2 })).toHaveText('架空 入江');
  await expect(member(page).getByLabel(/^名前/)).toHaveValue('架空 入江');
}

test('メンバー: 「休止にする」の返事が遅い間に別の人を選ぶと、2 人の内容が混ざらない', async ({ page, request }) => {
  await openTwoMembers(page, request);
  const reply = await hold(page, /\/api\/members\/\d+\/status$/, 'PUT');
  await member(page).getByRole('button', { name: '休止にする' }).click();
  await reply.sent;
  await members(page).getByRole('button', { name: /架空 入江/ }).click();
  reply.release();

  await expect(members(page).getByRole('button', { name: /架空 出田/ })).toContainText('休止');
  await expectSecondMember(page);
});

test('メンバー: 保存の返事が遅い間に別の人を選ぶと、その人のまま', async ({ page, request }) => {
  await openTwoMembers(page, request);
  const reply = await hold(page, /\/api\/members\/\d+$/, 'PUT');
  await member(page).getByLabel(/^名前/).fill('架空 出田（直し）');
  await member(page).getByRole('button', { name: '保存' }).click();
  await reply.sent;
  await members(page).getByRole('button', { name: /架空 入江/ }).click();
  reply.release();

  await expect(members(page).getByRole('button', { name: /架空 出田（直し）/ })).toBeVisible();
  await expectSecondMember(page);
});

test('メンバー: 保存の返事の前に別の人を選び、失敗した時は、前の人の分だと知らせる', async ({ page, request }) => {
  await openTwoMembers(page, request);
  const reply = await hold(page, /\/api\/members\/\d+$/, 'PUT', 502);
  await member(page).getByLabel(/^名前/).fill('架空 出田（直し）');
  await member(page).getByRole('button', { name: '保存' }).click();
  await reply.sent;
  await members(page).getByRole('button', { name: /架空 入江/ }).click();
  reply.release();

  await expect(member(page).getByRole('alert')).toContainText('できたかどうか分かりません');
  await expectSecondMember(page);
});

/** 「先の会」は、近い会と同じ日の後の時刻にする（活動の一覧は月ごと。日を離すと、月をまたぐ日に一覧に出ない。#156） */
const addLaterActivity = (request: APIRequestContext) => addActivityByApi(request, '架空の先の会', dayFromToday(2), '20:00');

test('活動: 保存の返事が遅い間に帯から別の活動へ移ると、その活動のまま', async ({ page, request }) => {
  await addLaterActivity(request);
  const near = await addActivityByApi(request, '架空の近い会', dayFromToday(2));
  expect((await request.post(`/api/activities/${near}/tasks`, { data: { content: '鍵を借りる' } })).status()).toBe(201);
  await page.goto('/');
  await expect(activity(page).getByRole('heading', { level: 2 })).toContainText('架空の近い会');
  await page.getByRole('region', { name: '活動の一覧' }).getByRole('button', { name: /架空の先の会/ }).click();

  const reply = await hold(page, /\/api\/activities\/\d+$/, 'PUT');
  await activity(page).getByRole('button', { name: '編集' }).click();
  await activity(page).getByLabel(/^題名/).fill('架空の先の会（直し）');
  await activity(page).getByRole('button', { name: '保存' }).click();
  await reply.sent;
  await notices(page).getByRole('button', { name: /架空の近い会の準備/ }).click();
  await expect(activity(page).getByRole('heading', { level: 2 })).toContainText('架空の近い会');
  reply.release();

  await expect(page.getByRole('region', { name: '活動の一覧' }).getByRole('button', { name: /架空の先の会（直し）/ })).toBeVisible();
  await expect(activity(page).getByRole('heading', { level: 2 })).toContainText('架空の近い会');
});

/** 確定の予約を 1 件作る */
async function confirmedReservation(request: APIRequestContext) {
  const day = dayFromToday(0);
  const activityId = await addActivityByApi(request, '架空の会場の会', day);
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number; name: string }[];
  const res = await request.post('/api/reservations', {
    data: { activityId, roomId: rooms.find((r) => r.name === '第 1 会議室')?.id, reservedOn: day, startTime: '19:00', endTime: '21:00' },
  });
  const created = (await res.json()) as { id: number; version: number };
  await request.put(`/api/reservations/${created.id}/status`, { data: { status: 'CONFIRMED', version: created.version } });
  return { id: created.id, day };
}

/** 収支の返事を待つ間に、会場のタブから「経費に入れる」を押す */
async function useReservationExpense(page: Page) {
  await page.getByRole('tab', { name: '会場' }).click();
  await page.getByRole('region', { name: '予約の一覧' }).getByRole('button', { name: /架空の会場の会/ }).click();
  await page.getByRole('region', { name: '予約の詳細' }).getByRole('button', { name: '経費に入れる' }).click();
}

test('収支: 保存の返事が遅い間に、会場の「経費に入れる」で開いた欄は消えない', async ({ page, request }) => {
  await confirmedReservation(request);
  await page.goto('/');
  await page.getByRole('tab', { name: '収支' }).click();
  const balance = page.getByRole('region', { name: '収支' });
  await balance.getByRole('button', { name: '＋ 経費を足す' }).click();
  const form = page.getByRole('form', { name: '経費を足す' });
  await form.getByLabel('金額（円・必須）').fill('120');
  const reply = await hold(page, /\/api\/expenses$/, 'POST');
  await form.getByRole('button', { name: '追加する', exact: true }).click();
  await reply.sent;

  await useReservationExpense(page);
  await expect(form.getByLabel('金額（円・必須）')).toHaveValue('500');
  reply.release();

  await expect(balance.getByRole('status')).toContainText('120 円 を足しました');
  await expect(balance.locator('.card', { hasText: '支出' })).toContainText('120 円');
  await expect(form.getByLabel('金額（円・必須）')).toHaveValue('500');
});

test('収支: 返事が「もう入れてあります」でも、後から開いた欄の上で確認を出さない', async ({ page, request }) => {
  const { id, day } = await confirmedReservation(request);
  const input = { spentOn: day, category: 'FACILITY', amount: 500, memo: '', reservationId: id };
  expect((await request.post('/api/expenses', { data: input })).status()).toBe(201);
  await page.goto('/');
  const asked: string[] = [];
  page.on('dialog', (d) => asked.push(d.message()));
  const reply = await hold(page, /\/api\/expenses$/, 'POST');
  await useReservationExpense(page);
  await page.getByRole('button', { name: '追加する', exact: true }).click();
  await reply.sent;
  await useReservationExpense(page);
  reply.release();

  const balance = page.getByRole('region', { name: '収支' });
  await expect(balance.getByRole('alert')).toContainText('前に開いていた欄の操作は、できませんでした');
  expect(asked.filter((m) => m.includes('もう 1 件入れますか'))).toEqual([]);
});

test('活動: 追加の返事の前に帯から移ろうとして失敗しても、追加の欄は残らない（2 件できない）', async ({ page, request }) => {
  const near = await addActivityByApi(request, '架空の近い会', dayFromToday(2));
  expect((await request.post(`/api/activities/${near}/tasks`, { data: { content: '鍵を借りる' } })).status()).toBe(201);
  await page.goto('/');
  await expect(activity(page).getByRole('heading', { level: 2 })).toContainText('架空の近い会');
  await page.getByRole('region', { name: '活動の一覧' }).getByRole('button', { name: '＋ 追加' }).click();
  await activity(page).getByLabel(/^題名/).fill('架空の新しい会');
  const reply = await hold(page, /\/api\/activities$/, 'POST');
  await activity(page).getByRole('button', { name: '追加する' }).click();
  await reply.sent;
  await page.route(/\/api\/activities\/\d+$/, (route) => route.fulfill({ status: 502, body: '' }));
  await notices(page).getByRole('button', { name: /架空の近い会の準備/ }).click();
  await expect(activity(page).getByRole('alert')).toBeVisible();
  reply.release();

  await expect(activity(page).getByRole('heading', { name: '活動を追加' })).toHaveCount(0);
});

/** 2 つの活動を作り、近い方を開いた状態にする */
async function openNearActivity(page: Page, request: APIRequestContext) {
  await addLaterActivity(request);
  await addActivityByApi(request, '架空の近い会', dayFromToday(2));
  await page.goto('/');
  await expect(activity(page).getByRole('heading', { level: 2 })).toContainText('架空の近い会');
}

async function openLaterActivity(page: Page) {
  await page.getByRole('region', { name: '活動の一覧' }).getByRole('button', { name: /架空の先の会/ }).click();
  await expect(activity(page).getByRole('heading', { level: 2 })).toContainText('架空の先の会');
}

test('活動: 準備を足す返事の前に別の活動へ移り、失敗した時は、どの活動の準備かを知らせる', async ({ page, request }) => {
  await openNearActivity(page, request);
  const reply = await hold(page, /\/api\/activities\/\d+\/tasks$/, 'POST', 502);
  await activity(page).getByLabel(/^準備を足す/).fill('鍵を借りる');
  await activity(page).getByRole('button', { name: '足す' }).click();
  await reply.sent;
  await openLaterActivity(page);
  reply.release();

  await expect(activity(page).getByRole('alert')).toContainText('架空の近い会の準備');
  await expect(activity(page).getByRole('alert')).toContainText('できたかどうか分かりません');
});

test('活動: メモの保存の返事の前に別の活動へ移り、失敗した時は、どの活動のメモかを知らせる', async ({ page, request }) => {
  await openNearActivity(page, request);
  const reply = await hold(page, /\/api\/activities\/\d+\/note$/, 'PUT', 502);
  const box = activity(page).getByRole('region', { name: '活動メモ' });
  await box.getByText('メモを書く').click();
  await box.locator('textarea').first().fill('架空のメモ');
  await box.getByRole('button', { name: 'メモを保存' }).click();
  await reply.sent;
  await openLaterActivity(page);
  reply.release();

  await expect(activity(page).getByRole('alert')).toContainText('架空の近い会のメモ');
});

test('活動: 送信中に同じ活動を押し直した時は、箱の中にいつもの失敗を出す', async ({ page, request }) => {
  await openNearActivity(page, request);
  const reply = await hold(page, /\/api\/activities\/\d+\/tasks$/, 'POST', 502);
  await activity(page).getByLabel(/^準備を足す/).fill('鍵を借りる');
  await activity(page).getByRole('button', { name: '足す' }).click();
  await reply.sent;
  const again = page.waitForResponse(/\/api\/activities\/\d+$/);
  await page.getByRole('region', { name: '活動の一覧' }).getByRole('button', { name: /架空の近い会/ }).click();
  await again;
  reply.release();

  await expect(activity(page).getByRole('region', { name: /^準備/ }).getByRole('alert')).toBeVisible();
  await expect(activity(page).getByText('前に開いていた欄')).toHaveCount(0);
});

test('活動: 移った後に準備とメモの両方が失敗したら、両方知らせる。閉じられる', async ({ page, request }) => {
  await openNearActivity(page, request);
  const task = await hold(page, /\/api\/activities\/\d+\/tasks$/, 'POST', 502);
  const note = await hold(page, /\/api\/activities\/\d+\/note$/, 'PUT', 502);
  await activity(page).getByLabel(/^準備を足す/).fill('鍵を借りる');
  await activity(page).getByRole('button', { name: '足す' }).click();
  const box = activity(page).getByRole('region', { name: '活動メモ' });
  await box.getByText('メモを書く').click();
  await box.locator('textarea').first().fill('架空のメモ');
  await box.getByRole('button', { name: 'メモを保存' }).click();
  await task.sent;
  await note.sent;
  await openLaterActivity(page);
  task.release();
  note.release();

  const alerts = activity(page).getByRole('alert');
  await expect(alerts.filter({ hasText: '架空の近い会の準備' })).toBeVisible();
  await expect(alerts.filter({ hasText: '架空の近い会のメモ' })).toBeVisible();
  await alerts.filter({ hasText: '架空の近い会の準備' }).getByRole('button', { name: '閉じる' }).click();
  await expect(alerts).toHaveCount(1);
});

test('メンバー: 失敗の知らせに、前に開いていた人の名前が出る', async ({ page, request }) => {
  await openTwoMembers(page, request);
  const reply = await hold(page, /\/api\/members\/\d+\/status$/, 'PUT', 502);
  await member(page).getByRole('button', { name: '休止にする' }).click();
  await reply.sent;
  await members(page).getByRole('button', { name: /架空 入江/ }).click();
  reply.release();

  await expect(member(page).getByRole('alert')).toContainText('架空 出田');
});

test('会費: 受け取りの返事が遅い間に帯から別の月へ移ると、その月の表が出る', async ({ page, request }) => {
  const [y, m] = dayFromToday(0).split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m - 2, 10)).toISOString().slice(0, 7);
  await addMemberByApi(request, '架空 出田', dayFromToday(-90));
  await addActivityByApi(request, '架空の先月の会', `${last}-10`);
  await addActivityByApi(request, '架空の今日の会', dayFromToday(0));

  await page.goto('/');
  await page.getByRole('tab', { name: '会費' }).click();
  const fees = page.getByRole('region', { name: '会費' });
  const reply = await hold(page, /\/api\/fees\/.*/, 'POST');
  await fees.getByRole('button', { name: '架空 出田 さんの会費を受け取る' }).click();
  await fees.getByRole('button', { name: /を記録する/ }).click();
  await reply.sent;
  await notices(page).getByRole('button', { name: /会費の未払い/ }).click();
  const lastHeading = `${Number(last.slice(0, 4))} 年 ${Number(last.slice(5))} 月の会費`;
  await expect(fees.getByRole('heading', { name: lastHeading })).toBeVisible();
  reply.release();

  await expect(fees.getByRole('status')).toContainText('記録しました');
  await expect(fees.getByRole('table')).toBeVisible();
  await expect(fees.getByRole('heading', { name: lastHeading })).toBeVisible();
});
