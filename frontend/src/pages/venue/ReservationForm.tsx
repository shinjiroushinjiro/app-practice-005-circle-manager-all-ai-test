// 予約の入力欄（登録と、直す時で同じ）。#68
import { hhmm, type Activity } from '../../api/activities';
import type { Room } from '../../api/reservations';
import { RoomSelectBox } from '../../components/RoomTag';
import { formatDay, formatYen } from '../../format';
import { feeFor, type ReservationErrors, type ReservationForm as Form } from './reservation';

type Props = {
  form: Form;
  errors: ReservationErrors;
  disabled: boolean;
  rooms: Room[];
  /** 新しく登録する時だけ、活動を選ぶ（直す時は、活動は変えられない） */
  activities: Activity[] | null;
  activityId: string;
  onActivityChange: ((id: string) => void) | null;
  activityError?: string;
  onChange: (f: Form) => void;
};

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <div id={id} className="err">
      {message}
    </div>
  ) : null;
}

export function ReservationForm({
  form,
  errors,
  disabled,
  rooms,
  activities,
  activityId,
  onActivityChange,
  activityError,
  onChange,
}: Props) {
  const field = (name: keyof Form) => ({
    id: `res-${name}`,
    disabled,
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `res-${name}-err` : undefined,
  });
  const room = rooms.find((r) => String(r.id) === form.roomId);
  const fee = feeFor(room, form.startTime, form.endTime);
  return (
    <>
      {onActivityChange && (
        <div>
          <label htmlFor="res-activity">活動（必須）</label>
          <select
            id="res-activity"
            disabled={disabled}
            value={activityId}
            aria-invalid={Boolean(activityError)}
            aria-describedby={activityError ? 'res-activity-err' : undefined}
            onChange={(e) => onActivityChange(e.target.value)}
          >
            <option value="">選んでください</option>
            {(activities ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {formatDay(a.heldOn)} {hhmm(a.startTime)} {a.title}
              </option>
            ))}
          </select>
          <FieldError id="res-activity-err" message={activityError} />
        </div>
      )}
      <div className="inline-fields">
        <div>
          <label htmlFor="res-roomId">部屋（必須）</label>
          <RoomSelectBox name={room?.name}>
            <select {...field('roomId')} value={form.roomId} onChange={(e) => onChange({ ...form, roomId: e.target.value })}>
              <option value="">選んでください</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}（{r.capacity} 名・2 時間 {formatYen(r.feePer2h)}）
                </option>
              ))}
            </select>
          </RoomSelectBox>
          <FieldError id="res-roomId-err" message={errors.roomId} />
        </div>
        <div>
          <label htmlFor="res-reservedOn">日付（必須）</label>
          <input type="date" {...field('reservedOn')} value={form.reservedOn} onChange={(e) => onChange({ ...form, reservedOn: e.target.value })} />
          <FieldError id="res-reservedOn-err" message={errors.reservedOn} />
        </div>
        {/* 開始と終了は組にする（幅が足りない時も、一緒に次の行へ。D-69） */}
        <div className="time-pair">
          <div>
            <label htmlFor="res-startTime">開始（15 分ごと）</label>
            <input type="time" step={900} {...field('startTime')} value={form.startTime} onChange={(e) => onChange({ ...form, startTime: e.target.value })} />
            <FieldError id="res-startTime-err" message={errors.startTime} />
          </div>
          <div>
            <label htmlFor="res-endTime">終了</label>
            <input type="time" step={900} {...field('endTime')} value={form.endTime} onChange={(e) => onChange({ ...form, endTime: e.target.value })} />
            <FieldError id="res-endTime-err" message={errors.endTime} />
          </div>
        </div>
      </div>
      <p className="gray fee-line">
        料金: {fee === null ? '部屋と時刻を入れると出ます' : formatYen(fee)}
        （2 時間ごと・切り上げ。保存した時の金額が残ります）
      </p>
    </>
  );
}
