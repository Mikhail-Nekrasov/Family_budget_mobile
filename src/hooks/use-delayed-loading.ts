import { useEffect, useState } from 'react';

export function useDelayedLoading(loading: boolean) {
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setElapsed(true), 500);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [loading]);

  return loading && elapsed;
}
