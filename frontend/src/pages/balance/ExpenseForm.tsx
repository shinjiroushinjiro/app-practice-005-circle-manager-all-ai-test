// 経費の登録・直す欄（E-1）。支出の一覧の下に出す。
import { CATEGORIES, type ExpenseCategory } from '../../api/balance';
import { MEMO_MAX } from './validate';

/** 書きかけの経費。id が null なら新しい経費、あれば直している経費（version は読んだ時の版） */
export type ExpenseDraft = {
  id: number | null;
  /** 会場の「経費に入れる」から開いた時の予約（E-2）。新しい経費の登録の時だけ */
  reservationId: number | null;
  version: number;
  spentOn: string;
  category: ExpenseCategory;
  amountText: string;
  memo: string;
  errors: { spentOn?: string; category?: string; amount?: string; memo?: string };
};

type Props = {
  draft: ExpenseDraft;
  busy: boolean;
  onChange: (patch: Partial<ExpenseDraft>) => void;
  onSave: () => void;
  onCancel: () => void;
};

export function ExpenseForm({ draft, busy, onChange, onSave, onCancel }: Props) {
  const { errors } = draft;
  const editing = draft.id !== null;
  return (
    <form
      className="expense-form"
      aria-label={editing ? '経費を直す' : '経費を足す'}
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <h4>{editing ? '経費を直す' : '経費を足す'}</h4>
      {draft.reservationId !== null && (
        <p className="note">会場の予約から入れています。実際に払った額と違えば、直してから保存してください（延長・キャンセル料など）。</p>
      )}
      <div className="expense-fields">
        <div>
          <label htmlFor="expense-date">日付（必須）</label>
          <input
            id="expense-date"
            type="date"
            value={draft.spentOn}
            disabled={busy}
            aria-invalid={Boolean(errors.spentOn)}
            aria-describedby={errors.spentOn ? 'expense-date-err' : undefined}
            onChange={(e) => onChange({ spentOn: e.target.value, errors: { ...errors, spentOn: undefined } })}
          />
          {errors.spentOn && (
            <div id="expense-date-err" className="err">
              {errors.spentOn}
            </div>
          )}
        </div>
        <div>
          <label htmlFor="expense-category">区分（必須）</label>
          <select
            id="expense-category"
            value={draft.category}
            disabled={busy}
            onChange={(e) => onChange({ category: e.target.value as ExpenseCategory })}
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="expense-amount">金額（円・必須）</label>
          <input
            id="expense-amount"
            inputMode="numeric"
            style={{ width: 110 }}
            value={draft.amountText}
            disabled={busy}
            aria-invalid={Boolean(errors.amount)}
            aria-describedby={errors.amount ? 'expense-amount-err' : undefined}
            onChange={(e) => onChange({ amountText: e.target.value, errors: { ...errors, amount: undefined } })}
          />
          {errors.amount && (
            <div id="expense-amount-err" className="err">
              {errors.amount}
            </div>
          )}
        </div>
        <div>
          <label htmlFor="expense-memo">メモ（{MEMO_MAX} 文字まで）</label>
          <input
            id="expense-memo"
            value={draft.memo}
            disabled={busy}
            aria-invalid={Boolean(errors.memo)}
            aria-describedby={errors.memo ? 'expense-memo-err' : undefined}
            onChange={(e) => onChange({ memo: e.target.value, errors: { ...errors, memo: undefined } })}
          />
          {errors.memo && (
            <div id="expense-memo-err" className="err">
              {errors.memo}
            </div>
          )}
        </div>
      </div>
      <div className="expense-actions">
        <button type="submit" className="btn main" disabled={busy}>
          {editing ? '直して保存' : '経費に追加'}
        </button>{' '}
        <button type="button" className="btn quiet" disabled={busy} onClick={onCancel}>
          やめる
        </button>
        {busy && <span className="gray"> 送っています…</span>}
      </div>
    </form>
  );
}
