// 日ごとの空きの表（R-8・D-50）の位置の計算。表は 8:00〜22:00（仮）。範囲に入らない予約は、隠さず文字で知らせる。
export const TABLE_START_HOUR = 8;
export const TABLE_END_HOUR = 22;

const START = TABLE_START_HOUR * 60;
const END = TABLE_END_HOUR * 60;
const SPAN = END - START;

export const toMinutes = (t: string): number => {
  const [h, m] = t.split(':');
  return Number(h) * 60 + Number(m);
};

export type Placement = {
  /** 表の左端からの位置と幅（%）。範囲に全く入らない時は null */
  box: { left: number; width: number } | null;
  /** 表の範囲からはみ出している（一部でも、全部でも） */
  outside: boolean;
};

/** 時刻（「10:00」「10:00:00」）を、表の上の位置にする。範囲の外は切り、はみ出したことを返す */
export function place(start: string, end: string): Placement {
  const s = toMinutes(start);
  const e = toMinutes(end);
  const outside = s < START || e > END;
  const from = Math.max(s, START);
  const to = Math.min(e, END);
  if (to <= from) return { box: null, outside };
  return { box: { left: ((from - START) / SPAN) * 100, width: ((to - from) / SPAN) * 100 }, outside };
}

/**
 * 時間が重なる予約を、別の段に分ける（重なった予約が、上の予約に隠れて押せなくならないように）。
 * 開始の早い順に、入る一番上の段へ入れる。接するだけ（終了 = 次の開始）なら同じ段でよい。
 * 返すのは、items と同じ順の段の番号（0 から）。
 */
export function assignLanes(items: { start: string; end: string }[]): number[] {
  const order = items.map((_, i) => i).sort((a, b) => toMinutes(items[a]!.start) - toMinutes(items[b]!.start) || a - b);
  const laneEnds: number[] = [];
  const lanes: number[] = Array.from({ length: items.length }, () => 0);
  for (const i of order) {
    const s = toMinutes(items[i]!.start);
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = toMinutes(items[i]!.end);
    lanes[i] = lane;
  }
  return lanes;
}

/** 目盛り（1 時間ごと）。left は % */
export const ticks = (): { hour: number; left: number }[] =>
  Array.from({ length: TABLE_END_HOUR - TABLE_START_HOUR + 1 }, (_, i) => ({
    hour: TABLE_START_HOUR + i,
    left: (i * 60 * 100) / SPAN,
  }));
