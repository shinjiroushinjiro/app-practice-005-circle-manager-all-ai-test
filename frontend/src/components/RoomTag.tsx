// 部屋の目印（色の四角 + 部屋の名前）。会場の一覧・空きの表・入力欄で、同じ部屋は同じ色にする。#123
// 色だけで区別しない（名前の文字を必ず付ける）。色は、状態の色（赤・黄・青・橙・灰）と重ならない物にする（D-64）。
import type { ReactNode } from 'react';

const PALETTE =['#2e7d32', '#7b3fa0', '#8d5524', '#00838f']; // 緑・紫・茶・青緑
const BY_NAME: Record<string, number> = { 小会議室: 0, '第 1 会議室': 1, '第 2 会議室': 2, 多目的室: 3 };

/** 部屋の名前から色を決める。知らない名前でも、同じ名前は同じ色になる */
export function roomColor(name: string): string {
  // 'constructor' などの名前が、物の持つ元からの項目に当たらないように、自分の項目だけを見る
  if (Object.hasOwn(BY_NAME, name)) return PALETTE[BY_NAME[name] ?? 0] ?? '#555';
  let sum = 0;
  for (const ch of name) sum += ch.codePointAt(0) ?? 0;
  return PALETTE[sum % PALETTE.length] ?? '#555';
}

/** 部屋を選ぶ欄の中の左に、選んでいる部屋の色の四角を出す（名前は欄に出ているので、下に重ねて出さない。D-69） */
export function RoomSelectBox({ name, children }: { name: string | undefined; children: ReactNode }) {
  return (
    <div className="room-select">
      {name !== undefined && <span className="room-dot" style={{ background: roomColor(name) }} aria-hidden="true" />}
      {children}
    </div>
  );
}

export function RoomTag({ name }: { name: string }) {
  return (
    <span className="room-tag">
      <span className="room-dot" style={{ background: roomColor(name) }} aria-hidden="true" />
      {name}
    </span>
  );
}
