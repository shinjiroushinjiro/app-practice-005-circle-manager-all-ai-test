import type { Activity } from '../../api/activities';
import { isPast } from './isPast';

type ManageProps = {
  a: Activity;
  busy: boolean;
  onCancel: (a: Activity) => void;
  onDelete: (a: Activity) => void;
};

export function ManageBox({ a, busy, onCancel, onDelete }: ManageProps) {
  return (
    <div className="box">
      <h3>中止・削除</h3>
      <button type="button" className={a.cancelled ? 'btn' : 'btn danger'} disabled={busy} onClick={() => onCancel(a)}>
        {a.cancelled ? '中止を外す' : '中止にする'}
      </button>{' '}
      {!isPast(a) && (
        <button type="button" className="btn quiet" disabled={busy} onClick={() => onDelete(a)}>
          この活動を消す
        </button>
      )}
      <div className="note">
        中止にしても記録は残り、出席の集計には入りません。
        {isPast(a) ? '過ぎた活動は消せません。' : '消すのは、登録の間違いのときだけにしてください。'}
      </div>
    </div>
  );
}
