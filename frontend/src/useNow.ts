import { useEffect, useState } from 'react';

/** 現在の時刻。開いたままでも進むように、15 秒ごとに読み直す */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
