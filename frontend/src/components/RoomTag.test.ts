import { describe, expect, it } from 'vitest';
import { roomColor } from './RoomTag';

describe('roomColor（部屋の色）', () => {
  it('4 つの部屋は、別々の色になる', () => {
    const colors = ['小会議室', '第 1 会議室', '第 2 会議室', '多目的室'].map(roomColor);
    expect(new Set(colors).size).toBe(4);
  });

  it('同じ名前は、いつも同じ色。知らない名前にも色がある', () => {
    expect(roomColor('第 1 会議室')).toBe(roomColor('第 1 会議室'));
    expect(roomColor('架空の新しい部屋')).toMatch(/^#[0-9a-f]{6}$/);
    expect(roomColor('架空の新しい部屋')).toBe(roomColor('架空の新しい部屋'));
  });

  it('状態の色（赤・黄・青・橙）とは、別の色にする', () => {
    const status = ['#b3261e', '#b8860b', '#1565c0', '#b34700'];
    for (const name of ['小会議室', '第 1 会議室', '第 2 会議室', '多目的室']) {
      expect(status).not.toContain(roomColor(name));
    }
  });
});
