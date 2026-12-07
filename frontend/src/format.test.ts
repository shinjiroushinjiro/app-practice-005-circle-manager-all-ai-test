import { describe, expect, it } from 'vitest';
import { formatDate, formatDay, formatMonth, formatYen, isRealDate, monthOf, shiftDay, shiftMonth, todayInTokyo } from './format';

describe('shiftDay', () => {
  it('月・年をまたぐ。うるう日も正しい', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2027-01-01', -1)).toBe('2026-12-31');
    expect(shiftDay('2028-02-28', 1)).toBe('2028-02-29');
  });
  it('日付が空・正しくなければ、そのまま返す', () => {
    expect(shiftDay('', 1)).toBe('');
    expect(shiftDay('2026-02-30', 1)).toBe('2026-02-30');
  });
});

describe('todayInTokyo', () => {
  it('日本の日付で決める（UTC では前の日でも、日本ではもう次の日）', () => {
    // UTC 2026-12-03 15:30 = 日本 2026-12-04 00:30
    expect(todayInTokyo(new Date('2026-12-03T15:30:00Z'))).toBe('2026-12-04');
  });
});

describe('formatDate', () => {
  it('「/」区切りにし、無ければ「—」', () => {
    expect(formatDate('2026-04-01')).toBe('2026/04/01');
    expect(formatDate(null)).toBe('—');
  });
});

describe('formatYen', () => {
  it('3 けたごとに区切って「円」を付ける', () => {
    expect(formatYen(21000)).toBe('21,000 円');
  });

  it('0 円とマイナス（赤字の繰越）も表せる', () => {
    expect(formatYen(0)).toBe('0 円');
    expect(formatYen(-1500)).toBe('-1,500 円');
  });

  it('小数は間違いとして断る', () => {
    expect(() => formatYen(1.5)).toThrow();
  });
});

describe('日付の部品', () => {
  it('formatDay は曜日を付ける', () => {
    expect(formatDay('2026-12-09')).toBe('12/09(水)');
    expect(formatDay('2026-12-13')).toBe('12/13(日)');
  });

  it('shiftMonth は年をまたげる', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-05', -13)).toBe('2025-04');
  });

  it('monthOf と formatMonth', () => {
    expect(monthOf('2026-12-09')).toBe('2026-12');
    expect(formatMonth('2026-01')).toBe('2026 年 1 月');
  });

  it('isRealDate はうるう年を見分ける', () => {
    expect(isRealDate('2028-02-29')).toBe(true);
    expect(isRealDate('2026-02-29')).toBe(false);
  });
});
