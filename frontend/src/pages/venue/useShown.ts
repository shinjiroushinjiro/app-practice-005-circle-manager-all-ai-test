import { useEffect, useRef } from 'react';

/** この欄が、まだ画面に出ているか。送った返事が届いた時に、別の欄へ移っていないかを確かめる（#145） */
export function useShown() {
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  return shown;
}
