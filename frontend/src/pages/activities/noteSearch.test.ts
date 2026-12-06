import { describe, expect, it } from 'vitest';
import { checkQuery } from './NoteSearch';

describe('checkQuery（D-38）', () => {
  it('空と、5 個までの言葉（全角の空白も区切り）は通る', () => {
    expect(checkQuery('')).toBeNull();
    expect(checkQuery('a b　c d e')).toBeNull();
  });

  it('6 個目の言葉は断る', () => {
    expect(checkQuery('a b c d e f')).toBe('言葉は 5 個までです');
  });

  it('全部で 100 文字まで。前後の空白は数えない', () => {
    expect(checkQuery(` ${'あ'.repeat(100)} `)).toBeNull();
    expect(checkQuery('あ'.repeat(101))).toBe('探す言葉は全部で 100 文字までです');
  });
});
