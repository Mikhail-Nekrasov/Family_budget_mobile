import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import { beginSave, saving, subscribeSaves } from '@/services/pending-save';

export function usePendingSave(key: string) {
  const visit = useRef<{ key: string } | null>(null);
  const busy = useSyncExternalStore(subscribeSaves, () => saving(key), () => false);
  useFocusEffect(useCallback(() => {
    visit.current = { key };
    return () => { visit.current = null; };
  }, [key]));

  function detach() {
    if (visit.current) visit.current = { key };
  }
  function begin() {
    const origin = visit.current;
    return beginSave(key, () => origin?.key === key && visit.current === origin);
  }
  return { busy, begin, detach };
}
