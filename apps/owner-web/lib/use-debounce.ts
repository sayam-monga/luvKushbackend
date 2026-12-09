import { useEffect, useState } from 'react';

// 250ms: fast enough to feel live while typing, slow enough to skip a request per keystroke
export function useDebounce<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
