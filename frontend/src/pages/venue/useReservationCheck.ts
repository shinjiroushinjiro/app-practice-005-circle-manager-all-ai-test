// 予約のフォームの警告（R-5・D-45）。入力が整っている間、保存する前に API へ問い合わせる（画面では計算しない）。
// 入力のたびに送らないよう少し待ち、遅れて届いた古い答えは捨てる（D-52 と同じ考え方）。
// 答えには「どの入力への答えか」の印（key）を付け、今の入力と違う答えは出さない（前の入力の警告を残さない）。
import { useEffect, useRef, useState } from 'react';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { checkReservation, type Warning } from '../../api/reservations';
import { toInput, validateReservation, type ReservationForm } from './reservation';

const WAIT_MS = 250;

type Result = { warnings: Warning[]; failed: string | null };
type Answer = Result & { key: string };
const NONE: Result = { warnings: [], failed: null };

/**
 * enabled が false、活動が未選択、入力が整っていない時は、問い合わせない。
 * reloadKey が変わると、問い合わせ直す（予約や利用不可日が変わった後など）。
 */
export function useReservationCheck(
  enabled: boolean,
  activityId: string,
  form: ReservationForm,
  excludeId: number | null,
  reloadKey: number,
): Result {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const seq = useRef(0);
  const { roomId, reservedOn, startTime, endTime } = form;
  const input = { roomId, reservedOn, startTime, endTime };
  const ready = enabled && activityId !== '' && Object.keys(validateReservation(input)).length === 0;
  const key = JSON.stringify([activityId, roomId, reservedOn, startTime, endTime, excludeId, reloadKey]);

  useEffect(() => {
    const mine = ++seq.current;
    if (!ready) return;
    const timer = window.setTimeout(() => {
      checkReservation(Number(activityId), toInput({ roomId, reservedOn, startTime, endTime }), excludeId).then(
        (warnings) => {
          if (mine === seq.current) setAnswer({ key, warnings, failed: null });
        },
        (e: unknown) => {
          if (mine === seq.current) setAnswer({ key, warnings: [], failed: e instanceof ApiFailure ? e.message : NETWORK_MESSAGE });
        },
      );
    }, WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [ready, key, activityId, roomId, reservedOn, startTime, endTime, excludeId]);

  return ready && answer?.key === key ? answer : NONE;
}
