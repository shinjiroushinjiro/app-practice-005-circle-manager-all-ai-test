// 日ごとの空きの表（R-8、D-50〜D-52）。1 日の 4 つの部屋を縦に、時間（8:00〜22:00）を横に並べ、
// 自分たちの有効な予約・他団体の予約・利用不可日を、色と文字の両方で区別して出す。何も無い所が空き。
// 日付が変わるたびに API から取り直し、遅れて届いた古い結果は捨てる。取れなかった時・取り直している間は、
// 別の日の表や空きを見せない（D-52）。時間が重なる予約は別の段に分けて、どれも押せるようにする。
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { hhmm } from '../../api/activities';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import {
  getDayAvailability,
  type ClosedDay,
  type DayAvailability,
  type OtherReservation,
  type Reservation,
} from '../../api/reservations';
import { RoomTag, roomColor } from '../../components/RoomTag';
import { formatDay, formatFullDay, shiftDay, timeInTokyo, todayInTokyo } from '../../format';
import {
  STEP,
  TABLE_END_HOUR,
  TABLE_START_HOUR,
  assignLanes,
  cellAt,
  firstConflict,
  place,
  rangeOf,
  ticks,
  toHHMM,
  toMinutes,
  type Busy,
} from './dayLayout';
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
  /** 表をなぞって時間を選べるか（予約や記録を入れている最中だけ）。選べない時は、その理由を文で出す */
  selectable: boolean;
  /** 右の欄が送っている最中か（その間はなぞれないので、理由を言い分ける。#155） */
  sending: boolean;
  /** 現在の時刻 */
  now: Date;
  /** 当日・過ぎた日なので、自分たちの予約ができない（D-72） */
  locked: boolean;
  /** なぞると、開いている予約は変えずに、新しい予約の追加へ切り替わる（D-73） */
  startsNew: boolean;
  /** なぞって決めた（部屋・開始・終了）。上の入力欄に入れる */
  onSelect: (roomId: number, start: string, end: string) => boolean;
};

const range = (start: string, end: string): string => `${hhmm(start)}〜${hhmm(end)}`;
const minRange = (a: number, b: number): string => `${toHHMM(a)}〜${toHHMM(b)}`;
const DAY_START = TABLE_START_HOUR * 60;
const DAY_END = TABLE_END_HOUR * 60;
const overlapText = (b: Busy): string => `${b.label} と重なるので、ここまでです`;

type RoomRow = DayAvailability['rooms'][number];
/** なぞっている最中（マウス・指）。anchor は最初のます、cur は今のます（どちらも開始の分） */
type Drag = { roomId: number; anchor: number; cur: number };
/** キーボードの選びかた。anchor が null の間は、開始を決める前 */
type Keys = { roomId: number; cur: number; anchor: number | null };

const LANE_HEIGHT = 22; // 1 段の高さ（px）
const MIN_TRACK = 44;

export function DayTable({ date, onDateChange, reloadKey, onPick, marker, selectable, sending, now, locked, startsNew, onSelect }: Props) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [keys, setKeys] = useState<Keys | null>(null);
  const prevKeys = keys;
  const byPointer = useRef(false); // 行にフォーカスが移ったのが、マウス・指の操作によるか
  const [blocked, setBlocked] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<DayAvailability | null>(null);
  // 失敗は「どの日の失敗か」と一緒に持つ（別の日に、前の日の失敗を出さない）
  const [failure, setFailure] = useState<{ date: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const seq = useRef(0);

  const today = todayInTokyo(now);
  // 22 時を過ぎると、最初に出すのは明日の表。今日と勘違いしないように、そう書く（D-71）
  const showsTomorrow = date === shiftDay(today, 1) && timeInTokyo(now) >= '22:00';

  // 日付が変わった・なぞれなくなった時は、途中の選びかたも知らせも捨てる（古い日の範囲を、新しい日に入れないため）
  // （描画の中で直す、React の勧める書き方。効果の中で state を変えると、もう 1 回描き直しになる）
  const scope = `${date}|${selectable}`;
  const [seenScope, setSeenScope] = useState(scope);
  if (scope !== seenScope) {
    setSeenScope(scope);
    setDrag(null);
    setKeys(null);
    setBlocked(null);
    setPicked(null);
  }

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

  // ---- 表をなぞって時間を選ぶ（A5）。すでに入っている時間と重なる所へは広げない ----
  const busyOf = (row: RoomRow): Busy[] => [
    ...row.closed.map((c) => ({ start: DAY_START, end: DAY_END, label: `利用不可${c.reason ? `（${c.reason}）` : ''}` })),
    ...row.own.map((r) =>({ start: toMinutes(r.startTime), end: toMinutes(r.endTime), label: `${STATUS_LABEL[r.status]} ${r.activityTitle} ${range(r.startTime, r.endTime)}` })),
    ...row.other.map((o) => ({ start: toMinutes(o.startTime), end: toMinutes(o.endTime), label: `他団体 ${range(o.startTime, o.endTime)}` })),
  ];

  function finish(row: RoomRow, a: number, b: number) {
    const r = rangeOf(a, b);
    setBlocked(null); // 決めたら、途中の「重なる」の知らせは消す
    // 確かめの窓でやめた時は、入っていないので「入れました」と言わない
    if (!onSelect(row.room.id, toHHMM(r.start), toHHMM(r.end))) return;
    setPicked(`${row.room.name} ${minRange(r.start, r.end)} を、${startsNew ? '新しい予約の欄' : '上の入力欄'}に入れました。`);
  }

  function pointerDown(e: PointerEvent<HTMLDivElement>, row: RoomRow) {
    if (!selectable || e.button !== 0 || (e.target as HTMLElement).closest('.dt-item')) return;
    byPointer.current = true;
    const box = e.currentTarget.getBoundingClientRect();
    const cell = cellAt((e.clientX - box.left) / box.width);
    const hit = firstConflict(busyOf(row), cell, cell + STEP);
    setPicked(null);
    if (hit) {
      setBlocked(`${hit.label} と重なるので、ここは選べません`);
      return;
    }
    setBlocked(null);
    setKeys(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ roomId: row.room.id, anchor: cell, cur: cell });
  }

  function pointerMove(e: PointerEvent<HTMLDivElement>, row: RoomRow) {
    if (!drag || drag.roomId !== row.room.id) return;
    const box = e.currentTarget.getBoundingClientRect();
    const cell = cellAt((e.clientX - box.left) / box.width);
    if (cell === drag.cur) {
      setBlocked(null); // 有効な所へ戻った
      return;
    }
    const r = rangeOf(drag.anchor, cell);
    const hit = firstConflict(busyOf(row), r.start, r.end);
    if (hit) {
      setBlocked(overlapText(hit)); // 重なる所へは広げない。ここまで
      return;
    }
    setBlocked(null);
    setDrag({ ...drag, cur: cell });
  }

  function pointerUp(row: RoomRow) {
    byPointer.current = false;
    if (drag && drag.roomId === row.room.id) finish(row, drag.anchor, drag.cur);
    setDrag(null);
  }

  function pointerCancel() {
    byPointer.current = false;
    setDrag(null);
    setBlocked(null);
  }

  // 行にフォーカスが来たら、キーボードの選びかたを始める（マウス・指で押した時は始めない。帯が残らないように）
  function focusRow(e: FocusEvent<HTMLDivElement>, row: RoomRow) {
    if (e.target !== e.currentTarget || byPointer.current) return;
    setKeys((k) => (k && k.roomId === row.room.id ? k : { roomId: row.room.id, cur: DAY_START, anchor: null }));
  }

  function blurRow(e: FocusEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    setKeys(null);
    setBlocked(null);
  }

  function keyDown(e: KeyboardEvent<HTMLDivElement>, row: RoomRow) {
    // 行の中の予約ボタンで押した Enter・Space は、ボタンのもの（予約を開く）。ここでは扱わない
    if (!selectable || e.target !== e.currentTarget) return;
    // マウスで行を押した後は、まだ keys が無い。最初のキーで始める
    const keys: Keys = prevKeys && prevKeys.roomId === row.room.id ? prevKeys : { roomId: row.room.id, cur: DAY_START, anchor: null };
    const move = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (move !== 0) {
      e.preventDefault();
      setPicked(null);
      const cur = Math.min(DAY_END - STEP, Math.max(DAY_START, keys.cur + move * (e.shiftKey ? 60 : STEP)));
      if (keys.anchor !== null) {
        const r = rangeOf(keys.anchor, cur);
        const hit = firstConflict(busyOf(row), r.start, r.end);
        if (hit) {
          setBlocked(overlapText(hit));
          return;
        }
      }
      setBlocked(null);
      setKeys({ ...keys, cur });
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (keys.anchor === null) {
        const hit = firstConflict(busyOf(row), keys.cur, keys.cur + STEP);
        if (hit) setBlocked(`${hit.label} と重なるので、ここは選べません`);
        else {
          setBlocked(null);
          setKeys({ ...keys, anchor: keys.cur });
        }
      } else {
        finish(row, keys.anchor, keys.cur);
        setKeys({ ...keys, anchor: null });
      }
    } else if (e.key === 'Escape' && keys.anchor !== null) {
      e.preventDefault();
      setBlocked(null);
      setKeys({ ...keys, anchor: null });
    }
  }

  /** いまなぞっている範囲（マウス・指、またはキーボード）。表に帯で出す */
  const live = drag
    ? { roomId: drag.roomId, ...rangeOf(drag.anchor, drag.cur), cursorOnly: false }
    : keys
      ? { roomId: keys.roomId, ...rangeOf(keys.anchor ?? keys.cur, keys.cur), cursorOnly: keys.anchor === null }
      : null;
  const guide = sending
    ? '送っています。終わるまで、表はなぞれません。'
    : locked
    ? '当日と過ぎた日は、予約できません。「次の日」などで、明日以降の日を選んでください。'
    : !selectable
    ? '予約や他団体の予約を追加する（または開く）と、この表の空いている所をなぞって、時間を選べます。'
    : blocked ??
      picked ??
      (live
        ? live.cursorOnly
          ? `${toHHMM(live.start)} にいます。Enter で開始にします（← → で動かす。Shift を押すと 1 時間ずつ）。`
          : `${minRange(live.start, live.end)} を選んでいます。${keys && keys.anchor !== null ? 'Enter で決めます（Esc でやめる）。' : '離すと決まります。'}`
        : `空いている所をなぞると、${startsNew ? '新しい予約の追加に切り替わり、その時間が入ります' : '上の入力欄に時間が入ります'}（15 分ごと）。キーボードでは、部屋の行に移って ← → と Enter を使います。`);

  return (
    <section className="box day-table" aria-labelledby="day-title" data-testid="day-table">
      <h3 id="day-title">その日の空き</h3>
      {/* いま見ている日を大きく出し、「今日」は別の日を見ている時だけ押せる（D-71） */}
      <div className="day-now">
        <button type="button" className="btn now" disabled={date === today} onClick={() => onDateChange(today)}>
          今日
        </button>
        <strong>{date ? formatFullDay(date) : '日付が入っていません'}</strong>
        <strong>
          <span className="sr-only">現在の時刻 </span>
          {timeInTokyo(now)}
        </strong>
        {showsTomorrow && <span className="day-tomorrow">明日のカレンダーです</span>}
      </div>
      <div className="day-head">
        <label htmlFor="day-date" className="sr-only">
          日付
        </label>
        <button type="button" className="btn" aria-label="前の日" disabled={!date} onClick={() => onDateChange(shiftDay(date, -1))}>
          ◀ 前の日
        </button>{' '}
        <input id="day-date" type="date" value={date} onChange={(e) => onDateChange(e.target.value)} />{' '}
        <button type="button" className="btn" aria-label="次の日" disabled={!date} onClick={() => onDateChange(shiftDay(date, 1))}>
          次の日 ▶
        </button>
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
              // 帯は行の高さいっぱい（1 つの部屋は 1 組だけ。D-70）。前からある重なりがある時だけ、段を分ける
              const laneHeight = (trackHeight - 4) / laneCount;
              return (
                <li key={row.room.id} className="dt-row" aria-label={`${row.room.name}（${row.room.capacity} 名）`}>
                  <div className="dt-name" style={{ borderLeft: `5px solid ${roomColor(row.room.name)}`, paddingLeft: 6 }}>
                    <RoomTag name={row.room.name} />
                    <small>{row.room.capacity} 名</small>
                  </div>
                  <div
                    className={selectable ? 'dt-track selectable' : 'dt-track'}
                    style={{ height: trackHeight }}
                    {...(selectable
                      ? {
                          tabIndex: 0,
                          role: 'group',
                          'aria-label': `${row.room.name}の時間を選ぶ。← → で動かし、Enter で決めます`,
                          onPointerDown: (e: PointerEvent<HTMLDivElement>) => pointerDown(e, row),
                          onPointerMove: (e: PointerEvent<HTMLDivElement>) => pointerMove(e, row),
                          onPointerUp: () => pointerUp(row),
                          onPointerCancel: pointerCancel,
                          onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => keyDown(e, row),
                          onFocus: (e: FocusEvent<HTMLDivElement>) => focusRow(e, row),
                          onBlur: blurRow,
                        }
                      : {})}
                  >
                    {marks.map((t) => (
                      <span key={t.hour} className={t.hour % 2 === 0 ? 'dt-line even' : 'dt-line'} style={{ left: `${t.left}%` }} aria-hidden="true" />
                    ))}
                    {locked && (
                      <span className="dt-off">予約できません（{date === today ? '当日' : '過ぎた日'}）</span>
                    )}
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
                      const style = {
                        left: `${box.left}%`,
                        width: `${box.width}%`,
                        top: 2 + (lanes[i] ?? 0) * laneHeight,
                        height: laneCount > 1 ? laneHeight - 2 : laneHeight,
                      };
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
                    {live && live.roomId === row.room.id && (
                      <span
                        className={blocked ? 'dt-pick bad' : 'dt-pick'}
                        style={{
                          left: `${place(toHHMM(live.start), toHHMM(live.end)).box?.left ?? 0}%`,
                          width: `${place(toHHMM(live.start), toHHMM(live.end)).box?.width ?? 0}%`,
                        }}
                        data-testid="day-pick"
                        aria-hidden="true"
                      >
                        {live.cursorOnly ? '' : minRange(live.start, live.end)}
                      </span>
                    )}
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
          <p className={blocked ? 'dt-guide bad' : 'dt-guide'} role="status" aria-live="polite" data-testid="day-guide">
            {guide}
          </p>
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
