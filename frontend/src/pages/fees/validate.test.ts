import { describe, expect, it } from 'vitest';
import { parseMonthlyFee, validateReceivedOn } from './validate';

describe('parseMonthlyFee', () => {
  it('円の整数を受け付ける（全角・カンマも）', () => {
    expect(parseMonthlyFee('3000')).toBe(3000);
    expect(parseMonthlyFee(' 3,500 ')).toBe(3500);
    expect(parseMonthlyFee('３，０００')).toBe(3000);
  });
  it('1〜1,000,000 円の外と、整数でないものを断る', () => {
    expect(parseMonthlyFee('')).toBe('月会費を入れてください');
    expect(parseMonthlyFee('0')).toBe('月会費は 1〜1,000,000 円です');
    expect(parseMonthlyFee('1000001')).toBe('月会費は 1〜1,000,000 円です');
    expect(parseMonthlyFee('1000000')).toBe(1_000_000);
    expect(parseMonthlyFee('-5')).toBe('月会費は円の整数で入れてください');
    expect(parseMonthlyFee('3000.5')).toBe('月会費は円の整数で入れてください');
    expect(parseMonthlyFee('abc')).toBe('月会費は円の整数で入れてください');
  });
});

describe('validateReceivedOn', () => {
  const today = '2026-12-05';
  it('今日まで受け付ける', () => {
    expect(validateReceivedOn('2026-12-05', today)).toBeNull();
    expect(validateReceivedOn('2026-11-30', today)).toBeNull();
  });
  it('空・無い日付・先の日付・2000 年より前を断る', () => {
    expect(validateReceivedOn('', today)).toBe('受け取った日を入れてください');
    expect(validateReceivedOn('2026-02-30', today)).toBe('受け取った日が正しい日付ではありません');
    expect(validateReceivedOn('2026-12-06', today)).toBe('受け取った日に、先の日付は入れられません');
    expect(validateReceivedOn('1999-12-31', today)).toBe('受け取った日は 2000 年以降にしてください');
  });
});
