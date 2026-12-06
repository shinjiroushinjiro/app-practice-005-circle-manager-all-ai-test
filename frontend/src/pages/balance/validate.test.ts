import { describe, expect, it } from 'vitest';
import { parseExpenseAmount, parseOpeningAmount, validateMemo, validateSpentOn, validateStartMonth } from './validate';

describe('経費の金額', () => {
  it('1〜1,000,000 円の整数を受け付ける（全角・カンマも）', () => {
    expect(parseExpenseAmount('1')).toBe(1);
    expect(parseExpenseAmount('1,000,000')).toBe(1_000_000);
    expect(parseExpenseAmount('７，０００')).toBe(7000);
  });
  it('0・範囲の外・文字・空は理由の文を返す', () => {
    expect(parseExpenseAmount('0')).toBe('金額は 1〜1,000,000 円です');
    expect(parseExpenseAmount('1000001')).toBe('金額は 1〜1,000,000 円です');
    expect(parseExpenseAmount('-5')).toBe('金額は円の整数で入れてください');
    expect(parseExpenseAmount('1.5')).toBe('金額は円の整数で入れてください');
    expect(parseExpenseAmount('  ')).toBe('金額を入れてください');
  });
});

describe('初期残高の金額', () => {
  it('0 円と 10,000,000 円は入る。マイナスと超過は断る', () => {
    expect(parseOpeningAmount('0')).toBe(0);
    expect(parseOpeningAmount('10000000')).toBe(10_000_000);
    expect(parseOpeningAmount('10000001')).toBe('初期残高は 0〜10,000,000 円です');
    expect(parseOpeningAmount('-1')).toBe('初期残高は 0 以上の円の整数で入れてください');
  });
});

describe('経費の日付', () => {
  it('初期残高が未登録なら、古い日付も入る', () => {
    expect(validateSpentOn('2020-01-05', null)).toBeNull();
  });
  it('初期残高の月の 1 日は入り、その前日は断る（D-11）', () => {
    expect(validateSpentOn('2026-04-01', '2026-04')).toBeNull();
    expect(validateSpentOn('2026-03-31', '2026-04')).toBe('初期残高の月（2026年4月）より前の日付は入れられません');
  });
  it('空・無い日付・範囲外の年を断る。先の日付は入る（D-54）', () => {
    expect(validateSpentOn('', null)).toBe('日付を入れてください');
    expect(validateSpentOn('2026-02-30', null)).toBe('日付が正しい日付ではありません');
    expect(validateSpentOn('1999-12-31', null)).toBe('日付は 2000〜2100 年にしてください');
    expect(validateSpentOn('2099-01-01', null)).toBeNull();
  });
});

describe('メモと使い始めの月', () => {
  it('メモは 100 文字まで', () => {
    expect(validateMemo('あ'.repeat(100))).toBeNull();
    expect(validateMemo('あ'.repeat(101))).toBe('メモは 100 文字までです');
  });
  it('使い始めの月は 2000〜2100 年の年月', () => {
    expect(validateStartMonth('2026-04')).toBeNull();
    expect(validateStartMonth('')).toBe('使い始めた月を入れてください');
    expect(validateStartMonth('2026-13')).toBe('使い始めた月を入れてください');
    expect(validateStartMonth('1999-12')).toBe('年は 2000〜2100 で指定してください');
  });
});
