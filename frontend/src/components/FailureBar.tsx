// 画面全体の断り（通信切れ・他の画面で変わった・見つからない など）を、右側の上に赤い帯で出す（5.1）。
// 色だけに頼らず、文で理由と次にすることを書く。
type Props = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  disabled?: boolean;
};

export function FailureBar({ message, actionLabel, onAction, disabled }: Props) {
  return (
    <div className="bar err" role="alert">
      <span>{message}</span>
      {actionLabel && onAction && (
        <button type="button" className="btn" onClick={onAction} disabled={disabled}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
