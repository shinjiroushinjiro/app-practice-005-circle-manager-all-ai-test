// 画面の見た目の写真を、全部の画面で撮る（私が目で見て、ずれ・折り返し・読みにくさを探すための道具）。
// 自動で確かめるのは「横にはみ出していないか」と「欄とボタンの高さがそろっているか」の 2 つ。撮った写真は test-results/screens/幅/ に出る（次の実行で消える）。
// 機能を作るたびに、ここに画面を足し、撮った写真を実際に開いて見る（self-check.md 第 6 章）。
import type { Page } from '@playwright/test';
import { addActivityByApi, addMemberByApi, dayFromToday, expect, resetDb, test } from './fixtures';

// 1280 はふだんの幅、1024 は要件の一番狭い幅（2.11。#127）、1920 は広い画面（中身が中央に置かれる。#162）
const WIDTHS = [1920, 1280, 1024];

async function shot(page: Page, name: string) {
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: `test-results/screens/${width}/${name}.png`, fullPage: true });
  // 1 行の欄と、単独で置くボタンは、同じ高さ（36px。#131）。除くボタンは styles.css の例外と同じにする
  const wrong = await page
    .locator("input:not([type='checkbox']):not([type='radio']), select, .btn")
    .filter({ visible: true })
    .evaluateAll((els) =>
      els
        .filter(
          (el) =>
            !el.matches('table .btn, .tasks .btn, .err .btn, .notice-bar .btn, .btn.small') ||
            el.matches('.pay-form .btn, .task:has(input.name) .btn'),
        )
        .filter((el) => Math.round(el.getBoundingClientRect().height) !== 36)
        .map((el) => `${el.tagName} ${el.getAttribute('aria-label') ?? el.id ?? ''} ${el.textContent?.slice(0, 15) ?? ''}`),
    );
  expect.soft(wrong, `${name}（幅 ${width}px）の欄・ボタンの高さがそろっていない`).toEqual([]);
  const contentWidth = await page.locator(':root').evaluate((el) => el.scrollWidth);
  expect.soft(contentWidth, `${name}（幅 ${width}px）が横にはみ出している`).toBeLessThanOrEqual(width);
}

for (const width of WIDTHS) test(`全部の画面の写真を撮る（幅 ${width}px）`, async ({ page, request }) => {
  await page.setViewportSize({ width, height: 720 });
  await resetDb(request);
  const members = [] as number[];
  for (const name of ['架空 出田', '架空 欠田', '架空 新田']) members.push(await addMemberByApi(request, name));
  const past = await addActivityByApi(request, '架空の前の読書会', dayFromToday(-20));
  const soon = await addActivityByApi(request, '架空の次の読書会', dayFromToday(2));
  await addActivityByApi(request, '架空の英会話の会', dayFromToday(5));
  await request.put(`/api/activities/${past}/note`, {
    data: {
      content: '架空の本の第 3 章を読んだ。\n感想を順番に話した。',
      goodPoints: '全員が発言できた',
      improvements: '時間が足りなかった',
      handover: '次回は資料を先に配る',
      version: null,
    },
  });
  const rooms = (await (await request.get('/api/rooms')).json()) as { id: number; name: string }[];
  const room = rooms.find((r) => r.name === '第 1 会議室');
  if (!room) throw new Error('部屋が無い');
  const reserved = await request.post('/api/reservations', {
    data: { activityId: soon, roomId: room.id, reservedOn: dayFromToday(2), startTime: '19:00', endTime: '21:00' },
  });
  expect(reserved.status()).toBe(201);
  // 他団体の予約と施設の利用不可日（会場タブの一覧が 3 種類で並ぶ写真のため）
  const other = await request.post('/api/other-reservations', {
    data: { roomId: room.id, reservedOn: dayFromToday(2), startTime: '13:00', endTime: '15:00', label: '架空の囲碁クラブ' },
  });
  expect(other.status()).toBe(201);
  const closed = await request.post('/api/closed-days', {
    data: { roomId: null, closedOn: dayFromToday(2), reason: '架空の年末点検' },
  });
  expect(closed.status()).toBe(201);
  // 収支のタブ（初期残高と、今月・先月の経費）
  const opening = await request.post('/api/opening-balance', { data: { startMonth: dayFromToday(-60).slice(0, 7), amount: 50_000 } });
  expect(opening.status()).toBe(201);
  for (const [days, category, amount, memo] of [
    [0, 'FACILITY', 4_000, ''],
    [0, 'BOOK', 7_000, '架空の読書会の本'],
    [0, 'SALARY', 10_000, ''],
    [-35, 'SUPPLIES', 3_000, '架空の文房具'],
  ] as const) {
    const res = await request.post('/api/expenses', { data: { spentOn: dayFromToday(days), category, amount, memo } });
    expect(res.status()).toBe(201);
  }
  for (const content of ['会場の鍵を借りる', '資料を印刷する']) {
    await request.post(`/api/activities/${soon}/tasks`, { data: { content } });
  }

  await page.goto('/');
  await expect(page.getByText('読み込み中')).toHaveCount(0); // 読み込みの途中の写真を撮らない
  await expect(page.getByRole('region', { name: '活動メモ' }).getByText('次回は資料を先に配る')).toBeVisible();
  await shot(page, '1-活動-帯と準備と前回の申し送り');

  await page.getByText(/^出欠: 出席予定/).click();
  await page.getByRole('region', { name: /^準備/ }).locator('summary').click();
  await expect(page.getByRole('table')).toBeHidden(); // 閉じた状態の写真になっているか確かめる
  await expect(page.getByLabel(/^準備を足す/)).toBeHidden();
  await shot(page, '1b-活動-出欠と準備を閉じた');
  await page.getByText(/^出欠: 出席予定/).click();
  await page.getByRole('region', { name: /^準備/ }).locator('summary').click();
  await expect(page.getByLabel(/^準備を足す/)).toBeVisible();

  await page.getByRole('region', { name: '活動メモ' }).getByText('メモを書く').click();
  await shot(page, '2-活動-メモを開いた');

  await page.getByLabel(/^言葉/).fill('資料');
  await page.getByRole('button', { name: '探す', exact: true }).click();
  await expect(page.getByText('次回への申し送り: 次回は資料を先に配る')).toBeVisible();
  await shot(page, '3-活動-メモを探した結果');

  page.once('dialog', (d) => void d.accept()); // 書きかけは無いので出ないが、出ても進める
  await page.getByRole('region', { name: '過去のメモを探す' }).getByRole('button', { name: /架空の前の読書会/ }).click();
  await expect(page.getByRole('region', { name: '活動メモ' }).getByLabel('良かった点')).toHaveValue('全員が発言できた');
  await shot(page, '4-活動-書いてあるメモ');

  await page.getByRole('region', { name: '活動の詳細' }).getByRole('button', { name: '編集' }).click();
  await shot(page, '4b-活動-編集中');

  await page.getByRole('button', { name: '＋ 追加' }).click();
  await shot(page, '5-活動-追加の欄');

  for (const tab of ['メンバー', '会費', '会場', '収支']) {
    await page.getByRole('tab', { name: tab }).click();
    if (tab === '会場') await expect(page.getByTestId('day-table').getByRole('listitem')).toHaveCount(4);
    await shot(page, `6-${tab}`);
  }
  // 会場のタブ: 予約を選んだ状態と、追加の欄
  await page.getByRole('tab', { name: '会場' }).click();
  const venueList = page.getByRole('region', { name: '予約の一覧' });
  await venueList.getByRole('button', { name: /第 1 会議室.*申請中/ }).click();
  await expect(page.getByRole('region', { name: '予約の詳細' }).getByRole('heading', { name: /の予約/ })).toBeVisible();
  // 「その日の空き」の表が読み込まれてから撮る（読み込み前に撮ると、下が切れた写真になる）
  await expect(page.getByTestId('day-table').getByRole('listitem')).toHaveCount(4);
  // 警告は、保存前の問い合わせ（少し待ってから送る）の答えで出る。出てから撮る
  await expect(page.getByTestId('venue-warnings')).toBeVisible();
  await shot(page, '6b-会場-予約を選んだ');
  // 確定にすると「経費に入れる」の箱が出る（E-2）。確定の写真を撮ったら、申請中に戻せないので、最後に残す写真は上の 6b
  await page.getByRole('region', { name: '予約の詳細' }).getByRole('button', { name: /確定/ }).click();
  await expect(page.getByRole('button', { name: '経費に入れる' })).toBeVisible();
  await expect(page.getByTestId('venue-warnings')).toBeVisible();
  await shot(page, '6b2-会場-確定した予約（経費に入れる）');
  await venueList.getByRole('button', { name: '＋ 追加' }).click();
  await shot(page, '6c-会場-追加の欄');
  await page.getByRole('region', { name: '予約の詳細' }).getByRole('button', { name: '他団体の予約', exact: true }).click();
  await shot(page, '6d-会場-他団体の追加');
  await page.getByRole('region', { name: '予約の詳細' }).getByRole('button', { name: '施設の利用不可日', exact: true }).click();
  await shot(page, '6e-会場-利用不可日の追加');
  await venueList.getByRole('button', { name: /利用不可/ }).click();
  await expect(page.getByTestId('day-table').getByRole('listitem')).toHaveCount(4);
  await shot(page, '6f-会場-利用不可日を選んだ');
  // 収支のタブ: 経費の追加の欄と、年の収支
  await page.getByRole('tab', { name: '収支' }).click();
  await expect(page.getByRole('region', { name: '収支' }).getByRole('table').first()).toBeVisible();
  await page.getByRole('button', { name: '＋ 経費を足す' }).click();
  await shot(page, '6g-収支-経費の追加');
  await page.getByRole('button', { name: 'やめる' }).click();
  await page.getByRole('button', { name: '年の収支（1〜12 月）' }).click();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(14);
  await shot(page, '6h-収支-年');
  // 支払いの履歴も写るように、記録を 1 件入れる
  const list = (await (await request.get('/api/members')).json()) as { id: number; name: string }[];
  const paid = await request.post('/api/fees/payments', {
    data: { memberId: list.find((m) => m.name === '架空 出田')!.id, targetMonth: dayFromToday(0).slice(0, 7), receivedOn: dayFromToday(0), feeVersion: 0 },
  });
  expect(paid.status()).toBe(201);
  // 前の年の分も 1 件入れて、開いた形を写す（入会日を前の年にしてから）
  const lastYear = Number(dayFromToday(0).slice(0, 4)) - 1;
  const debtor = list.find((m) => m.name === '架空 出田')!.id;
  const member = (await (await request.get(`/api/members/${debtor}`)).json()) as { version: number };
  const moved = await request.put(`/api/members/${debtor}`, {
    data: { name: '架空 出田', joinedOn: `${lastYear}-01-01`, memo: '', version: member.version },
  });
  expect(moved.status()).toBe(200);
  await addActivityByApi(request, '架空の前の年の会', `${lastYear}-12-10`);
  const old = await request.post('/api/fees/payments', {
    data: { memberId: debtor, targetMonth: `${lastYear}-12`, receivedOn: dayFromToday(0), feeVersion: 0 },
  });
  expect(old.status()).toBe(201);
  await page.getByRole('tab', { name: 'メンバー' }).click();
  await page.getByRole('button', { name: /架空 出田/ }).first().click();
  await page.getByRole('button', { name: /年以前の記録/ }).click();
  await expect(page.getByRole('region', { name: '会費の支払い' }).getByRole('table')).toHaveCount(2);
  await expect(page.getByRole('region', { name: '参加状況' }).getByRole('table')).toBeVisible();
  await shot(page, '7-メンバー-編集');
  await page.getByRole('button', { name: '＋ 追加' }).filter({ visible: true }).click();
  await shot(page, '7b-メンバー-追加');

  expect(members).toHaveLength(3);
});
