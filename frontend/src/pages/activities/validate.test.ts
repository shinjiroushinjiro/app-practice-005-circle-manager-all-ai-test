// 活動の入力の決まり（要件定義書 2.10）。サーバーのテスト（ActivityApiTests）と同じ境目を確かめる。
import { describe, expect, it } from 'vitest';
import type { ActivityInput } from '../../api/activities';
import { normalizeActivity, validateActivity } from './validate';

const ok: ActivityInput = {
  heldOn: '2026-12-09',
  startTime: '19:00',
  endTime: '21:00',
  category: 'READING',
  title: '架空の読書会',
  content: '',
};

describe('validateActivity', () => {
  it('正しい入力なら断りは無い', () => {
    expect(validateActivity(ok)).toEqual({});
  });

  it('時刻は 15 分ごとで、終了は開始より後', () => {
    expect(validateActivity({ ...ok, startTime: '19:10' }).startTime).toBe('時刻は 15 分ごとにしてください');
    expect(validateActivity({ ...ok, endTime: '19:00' }).endTime).toBe('終了は開始より後にしてください');
    expect(validateActivity({ ...ok, endTime: '18:45' }).endTime).toBe('終了は開始より後にしてください');
    expect(validateActivity({ ...ok, startTime: '19:45', endTime: '20:00' })).toEqual({});
    // 秒が付いた形（API から読んだ値）でも数えられる
    expect(validateActivity({ ...ok, startTime: '19:00:00', endTime: '21:00:00' })).toEqual({});
  });

  it('日付と時刻は必須', () => {
    expect(validateActivity({ ...ok, heldOn: '' }).heldOn).toBe('日付を入れてください');
    expect(validateActivity({ ...ok, heldOn: '2026-02-30' }).heldOn).toBe('日付が正しくありません');
    expect(validateActivity({ ...ok, startTime: '' }).startTime).toBe('開始の時刻を入れてください');
    expect(validateActivity({ ...ok, endTime: '' }).endTime).toBe('終了の時刻を入れてください');
  });

  it('題名は必須で 100 文字まで、全角の空白だけも断る', () => {
    expect(validateActivity({ ...ok, title: '　' }).title).toBe('題名を入れてください');
    expect(validateActivity({ ...ok, title: 'あ'.repeat(100) }).title).toBeUndefined();
    expect(validateActivity({ ...ok, title: 'あ'.repeat(101) }).title).toBe('題名は 100 文字までです');
  });

  it('内容は 2,000 文字まで', () => {
    expect(validateActivity({ ...ok, content: 'a'.repeat(2001) }).content).toBe('内容は 2,000 文字までです');
  });
});

describe('normalizeActivity', () => {
  it('題名の前後の空白を除く', () => {
    expect(normalizeActivity({ ...ok, title: ' 架空の読書会　' }).title).toBe('架空の読書会');
  });
});
