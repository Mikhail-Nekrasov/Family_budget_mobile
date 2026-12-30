import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useBudgetDataRevision } from '@/hooks/use-budget-download-revision';
type ListState<Row> =
  | { status: 'ready'; rows: Row[] }
  | { status: 'error' };

const EMPTY_ROWS: never[] = [];

export function useFocusedList<Key extends string, Row>(
  key: Key,
  load: (key: Key) => Promise<Row[]>,
  paused = false,
  preloadBeforeFocus = false,
) {
  type Entry = ListState<Row>;
  const downloadRevision = useBudgetDataRevision();
  type AllTabs = Record<Key, Entry>;
  type Cache = Partial<AllTabs>;

  const [cache, setCache] = useState<Cache>({});
  
  const revision = useRef(0);
  const fresh = useRef<{ key: Key; load: typeof load; version: number } | null>(null);
  const hasFocused = useRef(false);
  const warmedKey = useRef<Key | null>(null);

  useFocusEffect(useCallback(() => {
    if (paused) return;

    hasFocused.current = true;
    const saved = fresh.current;
    if (saved?.key === key && saved.load === load && saved.version === downloadRevision) return;
    fresh.current = null;

    let active = true;
    const startRevision = revision.current;

    async function refresh() {
      try {
        const rows = await load(key);

        if (active && revision.current === startRevision) {
          fresh.current = { key, load, version: downloadRevision };
          setCache((current) => {
            const previous = current[key];
            if (
              previous?.status === 'ready' &&
              JSON.stringify(previous.rows) === JSON.stringify(rows)
            ) {
              return current;
            }
            return { ...current, [key]: { status: 'ready', rows } };
          });
        }
      } catch {
        if (!active || revision.current !== startRevision) return;

        if (__DEV__) console.warn('Failed to refresh list');
        setCache((current) => current[key]
          ? current
          : { ...current, [key]: { status: 'error' } });
      }
    }

    void refresh();

    return () => {
      active = false;
    };
  }, [downloadRevision, key, load, paused]));

  useEffect(() => {
    if (!preloadBeforeFocus || hasFocused.current || warmedKey.current !== null) {
      return;
    }

    let active = true;

    const startRevision = revision.current;
    void load(key).then((rows) => {
      if (!active || hasFocused.current || revision.current !== startRevision) return;
      fresh.current = { key, load, version: downloadRevision };
      warmedKey.current = key;
      setCache((current) => ({
        ...current,
        [key]: { status: 'ready', rows },
      }));
    }).catch(() => {
      if (active && !hasFocused.current) {
        if (__DEV__) console.warn('Failed to preload list');
      }
    });

    return () => { active = false; };
  }, [downloadRevision, key, load, preloadBeforeFocus]);

  function setRows(rows: Row[]) {
    fresh.current = null;
    revision.current += 1;
    setCache((current) => ({
      ...current,
      [key]: { status: 'ready', rows },
    }));
  }

  const entry = cache[key];

  return {
    rows: entry?.status === 'ready' ? entry.rows : EMPTY_ROWS,
    status: entry?.status ?? 'loading',
    setRows,
  };
}