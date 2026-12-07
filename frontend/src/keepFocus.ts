// キーボードで操作した後に、操作の位置（フォーカス）が画面の先頭へ戻らないようにする（#127）。
// 押したボタンが消える・押せなくなると、ブラウザーはフォーカスをどこにも置かない。
// その時は、元の部品が使えるなら戻し、使えないなら一番近い囲みの入力欄か、囲みそのものに置く。
// ボタンには移さない。続けて Enter を押すと、別の記録を消すなど、思わぬ操作になるため。
// Enter・Space で操作した後だけ働く。マウス・指で操作している間は、何もしない。

// 画面の書き換えが落ち着くまで待つ時間（ミリ秒）
const SETTLE_MS = 150;

// 移し先にしてよい部品。押すと記録が変わるもの（ボタン・チェック）は入れない
const FIELDS = 'input:enabled:not([type="checkbox"]):not([type="radio"]), select:enabled, textarea:enabled, summary';

export function keepFocus(): void {
  let armed = false;
  // Enter・Space を押した時にフォーカスがあった部品と、その囲み（内側から順）
  let trail: HTMLElement[] = [];
  let timer: number | undefined;
  // 返事を待っている通信の数。待っている間の「押せない」は一時的なので、動かさない
  let pending = 0;

  const restore = () => {
    if (!armed || pending > 0 || (document.activeElement && document.activeElement !== document.body)) return;
    const [last, ...around] = trail;
    if (!last) return;
    if (last.isConnected && last.checkVisibility() && !last.matches(':disabled')) {
      last.focus();
      return;
    }
    const box = around.find((el) => el.isConnected && el.checkVisibility());
    if (!box || box === document.body) return;
    const field = [...box.querySelectorAll<HTMLElement>(FIELDS)].find((el) => el.checkVisibility());
    if (field) {
      field.focus();
      return;
    }
    // 囲みそのものに置く。次の Tab で、中や次の部品へ進める
    if (!box.hasAttribute('tabindex')) {
      box.tabIndex = -1;
      box.addEventListener('blur', () => box.removeAttribute('tabindex'), { once: true });
    }
    box.focus();
  };

  const later = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(restore, SETTLE_MS);
  };

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Tab') armed = false;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const from = document.activeElement as HTMLElement | null;
      if (!from || from === document.body) return;
      armed = true;
      trail = [];
      for (let el: HTMLElement | null = from; el; el = el.parentElement) trail.push(el);
    },
    true,
  );
  document.addEventListener('pointerdown', () => (armed = false), true);

  const send = window.fetch.bind(window);
  window.fetch = async (...args) => {
    pending++;
    try {
      return await send(...args);
    } finally {
      pending--;
      later();
    }
  };

  new MutationObserver(later).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['disabled', 'hidden'],
  });
}
