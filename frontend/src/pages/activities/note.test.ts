import { describe, expect, it } from 'vitest';
import { NOTE_MAX, emptyNote, normalizeNote, sameNote, validateNote } from './note';

describe('validateNote（D-32）', () => {
  it('全部空と、空白だけ（全角も）は断る', () => {
    expect(validateNote(emptyNote()).content).toBe('どれか 1 つの欄に書いてください（メモを無くすなら「メモを消す」）');
    expect(validateNote({ content: '　 ', goodPoints: ' ', improvements: '', handover: '　' }).content).toBeDefined();
  });

  it('どれか 1 つ書けば通る', () => {
    expect(validateNote({ ...emptyNote(), handover: '次回は資料を先に配る' })).toEqual({});
  });

  it('各欄 2,000 文字まで。空白を除いた後で数える', () => {
    expect(validateNote({ ...emptyNote(), improvements: ` ${'あ'.repeat(NOTE_MAX)} ` })).toEqual({});
    expect(validateNote({ ...emptyNote(), improvements: 'あ'.repeat(NOTE_MAX + 1) }).improvements).toBe(
      '改善点は 2,000 文字までです',
    );
  });
});

describe('normalizeNote・sameNote', () => {
  it('前後の空白を除く', () => {
    expect(normalizeNote({ content: ' 内容 ', goodPoints: '', improvements: '', handover: '　申し送り　' })).toEqual({
      content: '内容',
      goodPoints: '',
      improvements: '',
      handover: '申し送り',
    });
  });

  it('4 つの欄が全部同じかを見る', () => {
    expect(sameNote(emptyNote(), emptyNote())).toBe(true);
    expect(sameNote(emptyNote(), { ...emptyNote(), goodPoints: 'a' })).toBe(false);
  });
});
