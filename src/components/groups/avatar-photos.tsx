import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { apiRequest } from '@/api/api-client';
import { useBudgetAuth } from '@/components/budget-auth';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { useOffline } from '@/hooks/use-offline';
import { planPhotos, type Photo, type PhotoMap } from '@/utils/avatar-photo';

type Photos = {
  photos: PhotoMap;
  change: (jpeg: string | null, expected: string) => Promise<void>;
};
const Context = createContext<Photos | null>(null);
export function usePhotos() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing PhotoProvider');
  return value;
}

export function PhotoProvider({ children }: PropsWithChildren) {
  const { user, needsSignIn } = useBudgetAuth();
  const id = needsSignIn ? undefined : user?.userId;
  return <ProfilePhotos key={id} id={id}>{children}</ProfilePhotos>;
}

function ProfilePhotos({ children, id }: PropsWithChildren<{ id?: string }>) {
  const db = useSQLiteContext();
  const { withBudgetSession } = useBudgetAuth();
  const offline = useOffline();
  const { groups, invitations, links, previews } = useGroupDirectory();
  const [photos, setPhotos] = useState<PhotoMap>({});
  const current = useRef<PhotoMap>({});
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current += 1; }, []);
  const refreshing = useRef(false);
  const queued = useRef(false);
  const mounted = useRef(false);
  const cache = useRef(Promise.resolve());
  const writing = useRef(false);

  const publish = useCallback((next: PhotoMap) => {
    if (!mounted.current || !id) return;
    const previous = current.current;
    current.current = next;
    setPhotos(next);
    cache.current = cache.current.then(async () => {
      for (const key of Object.keys(previous)) {
        if (!next[key]) await db.runAsync('DELETE FROM avatar_cache WHERE viewer=? AND ref=?', id, key);
      }
      for (const [key, value] of Object.entries(next)) {
        if (key.startsWith('u') && previous[key]?.version !== value.version) {
          await db.runAsync('INSERT OR REPLACE INTO avatar_cache(viewer,ref,version,image) VALUES(?,?,?,?)',
            id, key, value.version, value.image);
        }
      }
    }).catch(() => undefined);
  }, [db, id]);

  useEffect(() => {
    mounted.current = true;
    if (id) {
      cache.current = (async () => {
        await db.execAsync('CREATE TABLE IF NOT EXISTS avatar_cache(viewer TEXT, ref TEXT, version TEXT, image TEXT, PRIMARY KEY(viewer,ref))');
        const rows = await db.getAllAsync<Photo & { ref: string }>('SELECT * FROM avatar_cache WHERE viewer=?', id);
        if (!mounted.current || writing.current || current.current['u' + id]) return;
        const values = Object.fromEntries(rows.map(row => [row.ref, row]));
        current.current = values;
        setPhotos(values);
      })().catch(() => undefined);
    }
    return () => { mounted.current = false; invalidate(); };
  }, [db, id, invalidate]);

  const refresh = useCallback(async function synchronize(): Promise<void> {
    if (!id || offline || writing.current || !mounted.current) return;
    if (refreshing.current) { queued.current = true; return; }
    refreshing.current = true;
    const run = ++generation.current;
    try {
      await cache.current;
      if (run !== generation.current) return;
      const versions = await withBudgetSession(id, () => apiRequest('/api/avatars')) as Record<string, string>;
      if (run !== generation.current) return;
      const { keep, missing } = planPhotos(current.current, versions);
      // Revoke access immediately. Keep unchanged photos mounted during batch downloads.
      if (Object.keys(keep).length !== Object.keys(current.current).length) publish(keep);
      for (let offset = 0; offset < missing.length; offset += 12) {
        const batch = missing.slice(offset, offset + 12);
        const images = await withBudgetSession(id, headers => apiRequest('/api/avatars/images', {
          headers, method: 'POST', body: JSON.stringify(batch),
        })) as Record<string, string>;
        if (run !== generation.current) return;
        const next = { ...current.current };
        for (const [key, version] of Object.entries(versions)) {
          if (images[version]) next[key] = { version, image: images[version] };
        }
        publish(next);
      }
    } catch { /* Retry on reconnect, foreground or directory refresh. */ }
    finally {
      refreshing.current = false;
      if (queued.current) {
        queued.current = false;
        void synchronize();
      }
    }
  }, [id, offline, publish, withBudgetSession]);

  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 150);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, [groups, invitations, links, refresh]);

  async function change(jpeg: string | null, expected: string) {
    if (!id || offline || writing.current) throw new Error('Unavailable');
    writing.current = true;
    invalidate();
    try {
      const result = await withBudgetSession(id, headers => apiRequest('/api/avatars/me', {
        headers: { ...headers, 'Content-Type': 'text/plain', 'X-Avatar-Version': expected },
        method: jpeg ? 'PUT' : 'DELETE', body: jpeg ?? undefined,
      })) as Partial<Photo>;
      if (!mounted.current) return;
      const next = { ...current.current };
      if (result.version && result.image) next['u' + id] = { version: result.version, image: result.image };
      else delete next['u' + id];
      previews.clear();
      publish(next);
      await cache.current;
    } finally {
      writing.current = false;
      void refresh();
    }
  }

  return <Context.Provider value={{ photos, change }}>{children}</Context.Provider>;
}
