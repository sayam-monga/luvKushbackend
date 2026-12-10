import { useEffect, useState } from 'react';

/** 300ms: long enough to skip keystrokes mid-word, short enough to feel live on a phone. */
export function useDebounce<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
