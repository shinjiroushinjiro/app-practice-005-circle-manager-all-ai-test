import { describe, expect, it } from 'vitest';
import { assignLanes, cellAt, firstConflict, place, rangeOf, ticks, toHHMM } from './dayLayout';

describe('なぞって選ぶ（A5）', () => {
  it('表の位置を、15 分のますにする。端は外に出ない', () => {
    expect(toHHMM(cellAt(0))).toBe('08:00');
    expect(toHHMM(cellAt(0.999))).toBe('21:45'); // 最後のます（21:45〜22:00）
    expect(toHHMM(cellAt(1.5))).toBe('21:45');
    expect(toHHMM(cellAt(-0.2))).toBe('08:00');
    expect(toHHMM(cellAt(120 / 840 + 0.001))).toBe('10:00');
  });

  it('範囲は、どちらから引いても同じ。終わりのますの分だけ延びる', () => {
    const a = rangeOf(10 * 60, 11 * 60);
    expect(rangeOf(11 * 60, 10 * 60)).toEqual(a);
    expect(toHHMM(a.start)).toBe('10:00');
    expect(toHHMM(a.end)).toBe('11:15');
    expect(rangeOf(600, 600)).toEqual({ start: 600, end: 615 }); // 1 回押しただけ = 15 分
  });

  it('重なりは見つけるが、接するだけなら重なりではない', () => {
    const busy = [{ start: 10 * 60, end: 12 * 60, label: '他団体 10:00〜12:00' }];
    expect(firstConflict(busy, 11 * 60, 13 * 60)?.label).toBe('他団体 10:00〜12:00');
    expect(firstConflict(busy, 9 * 60, 10 * 60)).toBeUndefined(); // 終了 = 開始
    expect(firstConflict(busy, 12 * 60, 13 * 60)).toBeUndefined();
    expect(firstConflict(busy, 9 * 60, 10 * 60 + 15)).toBeDefined();
  });
});

describe('place（空きの表の位置）', () => {
  it('範囲の中は、位置と幅（%）になる', () => {
    // 8:00〜22:00 は 840 分。10:00〜12:00 は、120 分の所から 120 分の幅
    const p = place('10:00', '12:00');
    expect(p.outside).toBe(false);
    expect(p.box?.left).toBeCloseTo((120 / 840) * 100);
    expect(p.box?.width).toBeCloseTo((120 / 840) * 100);
  });

  it('API の「10:00:00」の形でも同じ', () => {
    expect(place('10:00:00', '12:00:00')).toEqual(place('10:00', '12:00'));
  });

  it('端にぴったり合う予約は、はみ出しにならない', () => {
    expect(place('08:00', '22:00')).toEqual({ box: { left: 0, width: 100 }, outside: false });
  });

  it('範囲をまたぐ予約は、切って出し、はみ出したと知らせる', () => {
    const p = place('07:00', '09:00');
    expect(p.outside).toBe(true);
    expect(p.box?.left).toBe(0);
    expect(p.box?.width).toBeCloseTo((60 / 840) * 100);
    expect(place('21:00', '23:00').outside).toBe(true);
  });

  it('範囲に全く入らない予約は、箱を出さず、はみ出したと知らせる', () => {
    expect(place('06:00', '08:00')).toEqual({ box: null, outside: true });
    expect(place('22:00', '23:00')).toEqual({ box: null, outside: true });
  });
});

describe('assignLanes（重なる予約を別の段に）', () => {
  it('重ならなければ、全部同じ段（0）', () => {
    expect(assignLanes([{ start: '10:00', end: '12:00' }, { start: '13:00', end: '14:00' }])).toEqual([0, 0]);
  });

  it('ぴったり接するだけなら、同じ段', () => {
    expect(assignLanes([{ start: '10:00', end: '12:00' }, { start: '12:00', end: '14:00' }])).toEqual([0, 0]);
  });

  it('重なると、別の段になる（渡した順のまま番号を返す）', () => {
    expect(assignLanes([{ start: '11:00', end: '13:00' }, { start: '10:00', end: '12:00' }])).toEqual([1, 0]);
  });

  it('3 つが重なれば 3 段。空いた段は、あとから使い回す', () => {
    const lanes = assignLanes([
      { start: '10:00', end: '14:00' },
      { start: '11:00', end: '12:00' },
      { start: '11:30', end: '13:00' },
      { start: '12:00', end: '13:00' },
    ]);
    expect(lanes).toEqual([0, 1, 2, 1]);
  });

  it('何も無ければ空', () => {
    expect(assignLanes([])).toEqual([]);
  });
});

describe('ticks（目盛り）', () => {
  it('8 時から 22 時まで、1 時間ごと 15 個', () => {
    const t = ticks();
    expect(t).toHaveLength(15);
    expect(t[0]).toEqual({ hour: 8, left: 0 });
    expect(t[14]?.hour).toBe(22);
    expect(t[14]?.left).toBeCloseTo(100);
  });
});
