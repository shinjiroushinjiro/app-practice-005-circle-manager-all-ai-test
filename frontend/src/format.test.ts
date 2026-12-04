import { describe, expect, it } from 'vitest';
import { formatDate, formatYen, todayInTokyo } from './format';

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
