import { describe, expect, it } from 'vitest';
import { formatYen } from './format';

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
