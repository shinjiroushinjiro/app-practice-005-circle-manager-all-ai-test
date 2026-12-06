// 予約のフォームの警告（R-5・D-45）。入力が整っている間、保存する前に API へ問い合わせる（画面では計算しない）。
// 入力のたびに送らないよう少し待ち、遅れて届いた古い答えは捨てる（D-52 と同じ考え方）。
import { useEffect, useRef, useState } from 'react';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { checkReservation, type Warning } from '../../api/reservations';
import { toInput, validateReservation, type ReservationForm } from './reservation';

const WAIT_MS = 250;

type Result = { warnings: Warning[]; failed: string | null };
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
  const [result, setResult] = useState<Result>(NONE);
  const seq = useRef(0);
  const { roomId, reservedOn, startTime, endTime } = form;

  useEffect(() => {
    const mine = ++seq.current;
    const input = { roomId, reservedOn, startTime, endTime };
    // 入力が変わったら、前の入力の警告は消す（新しい入力の横に、古い警告を残さない）
    setResult(NONE);
    if (!enabled || activityId === '' || Object.keys(validateReservation(input)).length > 0) {
      setResult(NONE);
      return;
    }
    const timer = window.setTimeout(() => {
      checkReservation(Number(activityId), toInput(input), excludeId).then(
        (warnings) => {
          if (mine === seq.current) setResult({ warnings, failed: null });
        },
        (e: unknown) => {
          if (mine === seq.current) setResult({ warnings: [], failed: e instanceof ApiFailure ? e.message : NETWORK_MESSAGE });
        },
      );
    }, WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, activityId, roomId, reservedOn, startTime, endTime, excludeId, reloadKey]);

  return result;
}
