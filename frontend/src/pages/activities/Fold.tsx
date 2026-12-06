// 活動の詳細の「折りたたみ」の見出し（#66）。見出しの行を押すと、中が開く・閉じる。
// 閉じても中の部品は消えない（書きかけの欄・読み込み済みの内容が残る）。見出しには要点を入れて、閉じたままでも分かるようにする。
// 開き閉じは React だけが持つ（details の自動の開き閉じは止める）。
import type { MouseEvent, ReactNode } from 'react';

type Props = {
  title: string;
  titleId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * true の間は、開いたままにして、閉じられない。エラー・書きかけ・途中の入力が、閉じた中に隠れないようにする
   * （保存できたように見えて、実は失敗していた、を防ぐ）。
   */
  forceOpen?: boolean;
  children: ReactNode;
};

export function Fold({ title, titleId, open, onOpenChange, forceOpen = false, children }: Props) {
  function toggle(e: MouseEvent) {
    e.preventDefault();
    if (!forceOpen) onOpenChange(!open);
  }
  return (
    <details className="fold" open={open || forceOpen}>
      <summary onClick={toggle}>
        <h3 id={titleId}>{title}</h3>
      </summary>
      {children}
    </details>
  );
}

/** 折りたたみの開き閉じ（活動を移っても保つ。一度閉じたら、次の活動でも閉じたまま） */
export type FoldState = { attendance: boolean; prep: boolean; venue: boolean };
