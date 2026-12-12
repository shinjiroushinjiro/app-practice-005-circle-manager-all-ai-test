// 画面を確かめるための、架空の見本データを API で入れる。人・団体・題名はすべて架空。
// 使い方: アプリ（API）を起動してから `node scripts/seed-demo.mjs`。メンバーが 1 人でもいる時は、何もしない。
// 日付は「今日（日本）」からの相対なので、いつ入れても、今月・先月・これからが揃う。

const API = 'http://127.0.0.1:8080/api';

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
const [y, m, d] = today.split('-').map(Number);
/** 今日から n 日後 */
const day = (n) => new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);

if ((await call('GET', '/members')).length > 0) {
  console.log('もうメンバーがいるので、何もしません。');
  process.exit(0);
}

// ---- メンバー（在籍・長く欠席・休止・退会） ----
const lastYear = y - 1;
const members = {};
for (const [name, joinedOn, memo] of [
  ['架空 青木', `${lastYear}-04-01`, '読書の習慣をつけたい'],
  ['架空 井上', `${lastYear}-04-01`, ''],
  ['架空 上田', day(-200), ''],
  ['架空 遠藤', day(-200), '仕事が忙しい時期がある'],
  ['架空 岡田', day(-120), ''],
  ['架空 加藤', day(-90), '英会話に興味がある'],
  ['架空 木村', day(-60), ''],
  ['架空 久保', day(-200), '資格の勉強で休止中'],
  ['架空 小林', day(-200), '引っ越しのため退会'],
]) {
  members[name] = (await call('POST', '/members', { name, joinedOn, memo })).id;
}

// ---- 活動（過ぎた回・今日・これから） ----
async function activity(offset, category, title, startTime = '19:00', endTime = '21:00', content = '') {
  const res = await call('POST', '/activities', { heldOn: day(offset), startTime, endTime, category, title, content });
  return res.activity.id;
}
const past = [];
for (const [offset, title] of [
  [-75, '架空の読書会（第 1 回）'],
  [-54, '架空の読書会（第 2 回）'],
  [-33, '架空の読書会（第 3 回）'],
  [-19, '架空の英会話の会'],
  [-6, '架空の読書会（第 4 回）'],
]) {
  past.push(await activity(offset, 'READING', title));
}
const next = await activity(2, 'READING', '架空の読書会（第 5 回）');
const later = await activity(9, 'READING', '架空の英会話の会（第 2 回）', '13:00', '15:00');
await activity(23, 'READING', '架空の年末の振り返りの会', '10:00', '12:00');

// 前の年の会（支払いの履歴の「今年より前」を出すため）
await activity(Math.round((Date.UTC(lastYear, 11, 10) - Date.UTC(y, m - 1, d)) / 86_400_000), 'READING', '架空の前の年の会');

// 欠席（遠藤さんは最近ずっと休み → 長く欠席）
async function absent(activityId, name) {
  await call('PUT', `/activities/${activityId}/attendances/${members[name]}`, { absent: true });
}
for (const id of past.slice(1)) await absent(id, '架空 遠藤');
await absent(past[4], '架空 岡田');
await absent(next, '架空 上田');

// ---- 休止・退会 ----
for (const [name, status] of [
  ['架空 久保', 'PAUSED'],
  ['架空 小林', 'LEFT'],
]) {
  const { version } = await call('GET', `/members/${members[name]}`);
  await call('PUT', `/members/${members[name]}/status`, { status, version });
}

// ---- 会費（先月は一部が未払い。今月は一部が受け取り済み） ----
async function pay(name, targetMonth, receivedOn = today) {
  await call('POST', '/fees/payments', { memberId: members[name], targetMonth, receivedOn, feeVersion: 0 });
}
await pay('架空 青木', `${lastYear}-12`);
const monthOf = (offset) => day(offset).slice(0, 7);
const paidMonths = new Set();
for (const offset of [-75, -54, -33]) {
  const month = monthOf(offset);
  if (paidMonths.has(month) || month === today.slice(0, 7)) continue;
  paidMonths.add(month);
  for (const name of ['架空 青木', '架空 井上', '架空 上田', '架空 加藤']) {
    try {
      await pay(name, month);
    } catch {
      // その月に出席していない人は、払う物が無い
    }
  }
}
for (const name of ['架空 青木', '架空 井上']) await pay(name, today.slice(0, 7)).catch(() => {});

// ---- 準備と活動メモ ----
for (const content of ['会場の鍵を借りる', '資料を印刷する', 'お茶を用意する']) {
  await call('POST', `/activities/${next}/tasks`, { content });
}
await call('PUT', `/activities/${past[4]}/note`, {
  content: '架空の本の第 3 章を読んだ。\n感想を順番に話した。',
  goodPoints: '全員が発言できた',
  improvements: '時間が足りなかった',
  handover: '次回は資料を先に配る',
  version: null,
});

// ---- 会場（自分たち・他団体・利用不可日。時間は重ねない） ----
const rooms = await call('GET', '/rooms');
const room = (name) => rooms.find((r) => r.name === name).id;
async function reserve(activityId, roomName, offset, startTime, endTime, confirmed) {
  const r = await call('POST', '/reservations', { activityId, roomId: room(roomName), reservedOn: day(offset), startTime, endTime });
  if (confirmed) await call('PUT', `/reservations/${r.id}/status`, { status: 'CONFIRMED', version: r.version });
}
await reserve(next, '第 1 会議室', 2, '19:00', '21:00', true);
await reserve(later, '第 2 会議室', 9, '13:00', '15:00', false);
for (const [roomName, offset, startTime, endTime, label] of [
  ['第 1 会議室', 2, '13:00', '15:00', '架空の囲碁クラブ'],
  ['小会議室', 2, '10:00', '12:00', '架空の合唱サークル'],
  ['多目的室', 9, '09:00', '12:00', '架空の町内会'],
]) {
  await call('POST', '/other-reservations', { roomId: room(roomName), reservedOn: day(offset), startTime, endTime, label });
}
await call('POST', '/closed-days', { roomId: null, closedOn: day(14), reason: '架空の設備点検' });

// ---- 収支 ----
await call('POST', '/opening-balance', { startMonth: monthOf(-90), amount: 50_000 });
for (const [offset, category, amount, memo] of [
  [-54, 'FACILITY', 1_000, ''],
  [-33, 'BOOK', 4_200, '架空の課題の本'],
  [-6, 'FACILITY', 500, ''],
  [-1, 'SUPPLIES', 800, '架空の文房具'],
]) {
  await call('POST', '/expenses', { spentOn: day(offset), category, amount, memo });
}

console.log('架空の見本データを入れました。');
