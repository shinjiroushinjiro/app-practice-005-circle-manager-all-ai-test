// 予約の警告（R-5・R-7・D-45）。黄色で出すだけで、保存は止めない。
// 問い合わせが失敗した時は「確かめられなかった」と出す（警告が無いように見せない。D-52 と同じ考え方）。
import type { Warning } from '../../api/reservations';

type Props = {
  warnings: Warning[];
  /** 問い合わせの失敗の文（あれば） */
  failed?: string | null;
};

export function WarningNote({ warnings, failed }: Props) {
  if (warnings.length === 0 && !failed) return null;
  return (
    <div className="note warn" role="status" data-testid="venue-warnings">
      {warnings.length > 0 && (
        <>
          <strong>注意（保存はできます）</strong>
          <ul className="plain">
            {warnings.map((w) => (
              <li key={`${w.type}-${w.message}`}>{w.message}</li>
            ))}
          </ul>
        </>
      )}
      {failed && <p>重なりなどを確かめられませんでした: {failed}。保存はできます。</p>}
    </div>
  );
}
