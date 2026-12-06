// 日ごとの空きの表（R-8、D-50〜D-52）。1 日の 4 つの部屋を縦に、時間（8:00〜22:00）を横に並べ、
// 自分たちの有効な予約・他団体の予約・利用不可日を、色と文字の両方で区別して出す。何も無い所が空き。
// 日付が変わるたびに API から取り直し、遅れて届いた古い結果は捨てる。取れなかった時・取り直している間は、
// 別の日の表や空きを見せない（D-52）。時間が重なる予約は別の段に分けて、どれも押せるようにする。
import { useEffect, useRef, useState } from 'react';
import { hhmm } from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import {
  getDayAvailability,
  type ClosedDay,
  type DayAvailability,
  type OtherReservation,
  type Reservation,
} from '../../api/reservations';
import { formatDay } from '../../format';
import { TABLE_END_HOUR, TABLE_START_HOUR, assignLanes, place, ticks } from './dayLayout';
import { STATUS_LABEL } from './reservation';

export type DayPick =
  | { kind: 'own'; item: Reservation }
  | { kind: 'other'; item: OtherReservation }
  | { kind: 'closed'; item: ClosedDay };

type Props = {
  date: string;
  onDateChange: (date: string) => void;
  /** 増えると、取り直す（予約や利用不可日が変わった後） */
  reloadKey: number;
  /** 表の予約を押した（左の一覧のその行を開く。D-51） */
  onPick: (pick: DayPick) => void;
  /** いま右で入れている時間の印（その日・その部屋の所に点線で出す）。なければ null */
  marker: { roomId: number; start: string; end: string } | null;
};

const range = (start: string, end: string): string => `${hhmm(start)}〜${hhmm(end)}`;

const LANE_HEIGHT = 22; // 1 段の高さ（px）
const MIN_TRACK = 44;

export function DayTable({ date, onDateChange, reloadKey, onPick, marker }: Props) {
  const [loaded, setLoaded] = useState<DayAvailability | null>(null);
  // 失敗は「どの日の失敗か」と一緒に持つ（別の日に、前の日の失敗を出さない）
  const [failure, setFailure] = useState<{ date: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    if (!date) return; // 日付が空の間は、表も失敗の文も出さない（下で date を見て出し分ける）
    getDayAvailability(date).then(
      (d) => {
        if (mine !== seq.current) return;
        setLoaded(d);
        setFailure(null);
      },
      (e: unknown) => {
        if (mine !== seq.current) return;
        // 古い表を残さない（取れていない日の「空き」を見せない）
        setLoaded(null);
        setFailure({ date, message: e instanceof ApiFailure ? e.message : NETWORK_MESSAGE });
      },
    );
  }, [date, reloadKey, retry]);

  // 取り直している間も、別の日の表は出さない（日付が変わった時は、読み込み中にする）
  const data = loaded && loaded.date === date ? loaded : null;
  const error = date && failure?.date === date ? failure.message : null;

  // 表の範囲（8:00〜22:00）に入らない予約は、隠さず文字で知らせる
  const outside: string[] = [];
  if (data) {
    for (const row of data.rooms) {
      for (const r of row.own) if (place(r.startTime, r.endTime).outside) outside.push(`${row.room.name} ${range(r.startTime, r.endTime)} ${r.activityTitle}`);
      for (const o of row.other) if (place(o.startTime, o.endTime).outside) outside.push(`${row.room.name} ${range(o.startTime, o.endTime)} 他団体`);
    }
  }
  const marks = ticks();

  return (
    <section className="box day-table" aria-labelledby="day-title" data-testid="day-table">
      <h3 id="day-title">その日の空き</h3>
      <div className="day-head">
        <label htmlFor="day-date">日付</label>{' '}
        <input id="day-date" type="date" value={date} onChange={(e) => onDateChange(e.target.value)} />
        {date && <span className="gray">　{formatDay(date)}</span>}
      </div>
      {!date && <p className="gray">日付を入れると、その日の空きが出ます。</p>}
      {error && (
        <div className="err" role="alert">
          その日の空きを読み込めませんでした: {error}{' '}
          <button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>
            もう一度読み込む
          </button>
        </div>
      )}
      {date && !data && !error && <p className="gray">読み込み中…</p>}
      {data && (
        <>
          <ul className="dt-grid" role="list" aria-label={`${formatDay(data.date)}の部屋ごとの予定`}>
            <li className="dt-row dt-axis" aria-hidden="true">
              <div className="dt-name" />
              <div className="dt-track">
                {marks
                  .filter((t) => t.hour % 2 === 0)
                  .map((t) => (
                    <span key={t.hour} className="dt-tick" style={{ left: `${t.left}%` }}>
                      {t.hour}
                    </span>
                  ))}
              </div>
            </li>
            {data.rooms.map((row) => {
              const mark = marker && marker.roomId === row.room.id ? place(marker.start, marker.end) : null;
              // 自分たちの予約と他団体の予約を、時間が重なれば別の段に分ける（どれも押せるように）
              const bars = [
                ...row.own.map((r) => ({ kind: 'own' as const, id: r.id, start: r.startTime, end: r.endTime, r })),
                ...row.other.map((o) => ({ kind: 'other' as const, id: o.id, start: o.startTime, end: o.endTime, o })),
              ].filter((b) => place(b.start, b.end).box !== null);
              const lanes = assignLanes(bars);
              const laneCount = Math.max(1, ...lanes.map((l) => l + 1));
              const trackHeight = Math.max(MIN_TRACK, 4 + laneCount * LANE_HEIGHT);
              return (
                <li key={row.room.id} className="dt-row" aria-label={`${row.room.name}（${row.room.capacity} 名）`}>
                  <div className="dt-name">
                    {row.room.name}
                    <small>{row.room.capacity} 名</small>
                  </div>
                  <div className="dt-track" style={{ height: trackHeight }}>
                    {marks.map((t) => (
                      <span key={t.hour} className="dt-line" style={{ left: `${t.left}%` }} aria-hidden="true" />
                    ))}
                    {row.closed.map((c) => (
                      <button
                        key={`c-${c.id}`}
                        type="button"
                        className="dt-item dt-closed"
                        style={{ left: 0, width: '100%' }}
                        title={`利用不可（${c.roomName ?? '全部の部屋'}）${c.reason ? `: ${c.reason}` : ''}`}
                        onClick={() => onPick({ kind: 'closed', item: c })}
                      >
                        利用不可{c.roomId === null ? '（全部の部屋）' : ''}
                        {c.reason ? `・${c.reason}` : ''}
                      </button>
                    ))}
                    {bars.map((b, i) => {
                      const box = place(b.start, b.end).box;
                      if (!box) return null;
                      const style = { left: `${box.left}%`, width: `${box.width}%`, top: 2 + (lanes[i] ?? 0) * LANE_HEIGHT };
                      if (b.kind === 'own') {
                        const label = `${STATUS_LABEL[b.r.status]} ${range(b.start, b.end)} ${b.r.activityTitle}`;
                        return (
                          <button
                            key={`o-${b.id}`}
                            type="button"
                            className={`dt-item dt-own dt-${b.r.status}`}
                            style={style}
                            title={label}
                            aria-label={label}
                            onClick={() => onPick({ kind: 'own', item: b.r })}
                          >
                            {STATUS_LABEL[b.r.status]} {b.r.activityTitle}
                          </button>
                        );
                      }
                      const label = `他団体 ${range(b.start, b.end)}${b.o.label ? ` ${b.o.label}` : ''}`;
                      return (
                        <button
                          key={`x-${b.id}`}
                          type="button"
                          className="dt-item dt-other"
                          style={style}
                          title={label}
                          aria-label={label}
                          onClick={() => onPick({ kind: 'other', item: b.o })}
                        >
                          他団体{b.o.label ? ` ${b.o.label}` : ''}
                        </button>
                      );
                    })}
                    {mark?.box && (
                      <span
                        className="dt-mark"
                        style={{ left: `${mark.box.left}%`, width: `${mark.box.width}%` }}
                        data-testid="day-marker"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="dt-legend">
            <span className="dt-key dt-own dt-CONFIRMED">確定</span>
            <span className="dt-key dt-own dt-PENDING">申請中</span>
            <span className="dt-key dt-other">他団体</span>
            <span className="dt-key dt-closed">利用不可</span>
            <span className="dt-key dt-mark">いま入れている時間</span>
            　何も無い所が空きです（{TABLE_START_HOUR}:00〜{TABLE_END_HOUR}:00）。
          </p>
          {outside.length > 0 && (
            <div className="note warn" role="status">
              表の範囲（{TABLE_START_HOUR}:00〜{TABLE_END_HOUR}:00）に入らない予約があります: {outside.join('、')}
            </div>
          )}
        </>
      )}
    </section>
  );
}
