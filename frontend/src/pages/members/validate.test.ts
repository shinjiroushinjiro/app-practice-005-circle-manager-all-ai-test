// メンバーの入力の決まり（要件定義書 2.10）。サーバーのテスト（MemberApiTests）と同じ境目を確かめる。
import { describe, expect, it } from 'vitest';
import { normalizeMember, validateMember } from './validate';

const ok = { name: '架空 一郎', joinedOn: '2026-04-01', memo: '' };

describe('validateMember', () => {
  it('正しい入力なら断りは無い', () => {
    expect(validateMember(ok)).toEqual({});
  });

  it('名前は必須で、空白だけも断る', () => {
    expect(validateMember({ ...ok, name: '' }).name).toBe('名前を入れてください');
    expect(validateMember({ ...ok, name: '   ' }).name).toBe('名前を入れてください');
    expect(validateMember({ ...ok, name: '　　' }).name).toBe('名前を入れてください'); // 全角の空白（サーバーと同じ）
  });

  it('名前は 50 文字までで、前後の空白は数えない', () => {
    expect(validateMember({ ...ok, name: '架'.repeat(50) }).name).toBeUndefined();
    expect(validateMember({ ...ok, name: ` ${'架'.repeat(50)} ` }).name).toBeUndefined();
    expect(validateMember({ ...ok, name: '架'.repeat(51) }).name).toBe('名前は 50 文字までです');
  });

  it('入会日は必須で、無い日付は断る', () => {
    expect(validateMember({ ...ok, joinedOn: '' }).joinedOn).toBe('入会日を入れてください');
    expect(validateMember({ ...ok, joinedOn: '2026-02-30' }).joinedOn).toBe('入会日が正しい日付ではありません');
    expect(validateMember({ ...ok, joinedOn: '2028-02-29' }).joinedOn).toBeUndefined();
  });

  it('メモは 2,000 文字まで', () => {
    expect(validateMember({ ...ok, memo: 'a'.repeat(2000) }).memo).toBeUndefined();
    expect(validateMember({ ...ok, memo: 'a'.repeat(2001) }).memo).toBe('メモは 2,000 文字までです');
  });
});

describe('normalizeMember', () => {
  it('名前の前後の空白を除き、メモはそのまま', () => {
    expect(normalizeMember({ name: '  架空 一郎 ', joinedOn: '2026-04-01', memo: ' 前後も残す ' })).toEqual({
      name: '架空 一郎',
      joinedOn: '2026-04-01',
      memo: ' 前後も残す ',
    });
  });
});
