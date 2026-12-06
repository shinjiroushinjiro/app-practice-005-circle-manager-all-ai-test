import { describe, expect, it } from 'vitest';
import type { Activity } from '../../api/activities';
import { prepLabel, TASK_MAX, validateTaskContent } from './prep';

describe('validateTaskContent（2.10）', () => {
  it('空と、空白だけ（全角も）は断る', () => {
    expect(validateTaskContent('')).toBe('準備の内容を入れてください');
    expect(validateTaskContent('　 　')).toBe('準備の内容を入れてください');
  });

  it('前後の空白を除いて 100 文字まで', () => {
    expect(validateTaskContent(`  ${'あ'.repeat(TASK_MAX)}  `)).toBeNull();
    expect(validateTaskContent('あ'.repeat(TASK_MAX + 1))).toBe('準備の内容は 100 文字までです');
  });
});

const base: Activity = {
  id: 1,
  heldOn: '2999-01-01',
  startTime: '19:00:00',
  endTime: '21:00:00',
  category: 'READING',
  title: '架空の会',
  content: '',
  cancelled: false,
  version: 0,
  targetCount: 0,
  absentCount: 0,
  attendingCount: 0,
  taskCount: 3,
  openTaskCount: 2,
};

describe('prepLabel（D-27）', () => {
  it('これからの活動は、残りの数を出す。全部済みなら「済み」', () => {
    expect(prepLabel(base)).toBe('準備 残り 2');
    expect(prepLabel({ ...base, openTaskCount: 0 })).toBe('準備 済み');
  });

  it('タスクが無い活動には出さない', () => {
    expect(prepLabel({ ...base, taskCount: 0, openTaskCount: 0 })).toBeNull();
  });

  it('中止の活動と過ぎた活動には出さない', () => {
    expect(prepLabel({ ...base, cancelled: true })).toBeNull();
    expect(prepLabel({ ...base, heldOn: '2000-01-01' })).toBeNull();
  });
});
