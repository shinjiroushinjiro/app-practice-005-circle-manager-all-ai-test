// 書きかけ（保存していない変更）の知らせ。入力欄の上に出し続ける（確認の窓の前に気づけるように。添削 A4・#111）。
// 橙 = 書きかけ。赤は「退会・消す」の色なので使わない。保存ボタンも、書きかけの間は `btn warn`（橙）にする（saveClass）。
// 場所は常に空けておき、出たり消えたりで下の欄がずれないようにする。
export const DIRTY_TEXT = '保存していない変更があります';

/** 保存ボタンの class。書きかけの間は橙、そうでなければ青 */
export const saveClass = (dirty: boolean): string => (dirty ? 'btn warn' : 'btn main');

export function DirtyNote({ dirty }: { dirty: boolean }) {
  return (
    <div className={dirty ? 'dirty-note' : 'dirty-note off'} role="status">
      {dirty && DIRTY_TEXT}
    </div>
  );
}
