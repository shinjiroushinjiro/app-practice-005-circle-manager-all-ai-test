// 初期残高（E-4・D-11）の見せ方と、登録・直す欄。未登録の時は「登録してください」と出す（0 円とはしない）。
import type { OpeningBalance } from '../../api/balance';
import { formatMonth, formatYen } from '../../format';

/** 書きかけの初期残高 */
export type OpeningDraft = { startMonth: string; amountText: string; errors: { startMonth?: string; amount?: string } };

type Props = {
  opening: OpeningBalance;
  draft: OpeningDraft | null;
  busy: boolean;
  onStart: () => void;
  onChange: (patch: Partial<OpeningDraft>) => void;
  onSave: () => void;
  onCancel: () => void;
};

export function OpeningPanel({ opening, draft, busy, onStart, onChange, onSave, onCancel }: Props) {
  if (!draft) {
    return opening.registered && opening.startMonth !== null && opening.amount !== null ? (
      <div>
        初期残高: <strong>{formatMonth(opening.startMonth)}から {formatYen(opening.amount)}</strong>{' '}
        <button type="button" className="btn quiet small" disabled={busy} onClick={onStart}>
          直す
        </button>
      </div>
    ) : (
      <div>
        初期残高: <span className="red">未登録</span>{' '}
        <button type="button" className="btn main small" disabled={busy} onClick={onStart}>
          登録する
        </button>
      </div>
    );
  }
  return (
    <form
      className="opening-form"
      aria-label={opening.registered ? '初期残高を直す' : '初期残高を登録する'}
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <div className="expense-fields">
        <div>
          <label htmlFor="opening-month">使い始めた月（必須）</label>
          <input
            id="opening-month"
            type="month"
            value={draft.startMonth}
            disabled={busy}
            aria-invalid={Boolean(draft.errors.startMonth)}
            aria-describedby={draft.errors.startMonth ? 'opening-month-err' : undefined}
            onChange={(e) => onChange({ startMonth: e.target.value, errors: { ...draft.errors, startMonth: undefined } })}
          />
          {draft.errors.startMonth && (
            <div id="opening-month-err" className="err">
              {draft.errors.startMonth}
            </div>
          )}
        </div>
        <div>
          <label htmlFor="opening-amount">その月の 1 日の残高（円・必須）</label>
          <input
            id="opening-amount"
            inputMode="numeric"
            style={{ width: 120 }}
            value={draft.amountText}
            disabled={busy}
            aria-invalid={Boolean(draft.errors.amount)}
            aria-describedby={draft.errors.amount ? 'opening-amount-err' : undefined}
            onChange={(e) => onChange({ amountText: e.target.value, errors: { ...draft.errors, amount: undefined } })}
          />
          {draft.errors.amount && (
            <div id="opening-amount-err" className="err">
              {draft.errors.amount}
            </div>
          )}
        </div>
      </div>
      <p className="note">
        {opening.registered
          ? '直すと、すべての月の繰越が変わります。この月より前の日付の会費・経費は入れられません。'
          : 'この月より前の日付の会費・経費は入れられません。後から変えると、すべての月の繰越が変わります。'}
      </p>
      <button type="submit" className="btn main" disabled={busy}>
        {opening.registered ? '保存' : '登録する'}
      </button>{' '}
      <button type="button" className="btn quiet" disabled={busy} onClick={onCancel}>
        やめる
      </button>
    </form>
  );
}
