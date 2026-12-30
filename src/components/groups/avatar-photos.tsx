import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { ApiError } from '@/api/api-error';
import { apiRequest } from '@/api/api-client';
import { useBudgetAuth } from '@/components/budget-auth';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { getOffline, useOffline } from '@/hooks/use-offline';
import { photoDecision, previewPhotos, planPhotos, type Photo, type PhotoMap } from '@/utils/avatar-photo';

type Photos = {
  photos: PhotoMap;
  ready: boolean;
  conflict?: { local: Photo; server?: Photo };
  resolve: (local: boolean) => Promise<void>;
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
  const [ready, setReady] = useState(false);
  const [edit, setEdit] = useState<Photo>();
  const [conflict, setConflict] = useState<Photos['conflict']>();
  const pending = useRef<Photo | undefined>(undefined);
  const key = 'u' + id;
  const current = useRef<PhotoMap>({});
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current += 1; }, []);
  const refreshing = useRef(false);
  const retried = useRef(false);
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

  // Serialize the outbox with cache updates, but never hold a DB lock during HTTP.
  const store = useCallback(async (value?: Photo) => {
    if (!id) throw new Error('Unavailable');
    const write = cache.current.then(async () => {
      if (value) {
        await db.runAsync("INSERT OR REPLACE INTO avatar_cache(viewer,ref,version,image) VALUES(?,'pending',?,?)",
          id, value.version, value.image);
      } else {
        await db.runAsync("DELETE FROM avatar_cache WHERE viewer=? AND ref='pending'", id);
      }
      if (!mounted.current) return;
      pending.current = value;
      setEdit(value);
      setConflict(undefined);
      previews.clear();
    });
    cache.current = write.catch(() => undefined);
    await write;
  }, [db, id, previews]);

  useEffect(() => {
    mounted.current = true;
    if (id) {
      cache.current = (async () => {
        await db.execAsync('CREATE TABLE IF NOT EXISTS avatar_cache(viewer TEXT, ref TEXT, version TEXT, image TEXT, PRIMARY KEY(viewer,ref))');
        const rows = await db.getAllAsync<Photo & { ref: string }>('SELECT * FROM avatar_cache WHERE viewer=?', id);
        if (!mounted.current || writing.current || current.current['u' + id]) return;
        const saved = rows.find(row => row.ref === 'pending');
        pending.current = saved;
        setEdit(saved);
        setReady(true);
        const values = Object.fromEntries(rows.filter(row => row.ref !== 'pending').map(row => [row.ref, row]));
        current.current = values;
        setPhotos(values);
      })().catch(() => undefined);
    }
    return () => { mounted.current = false; invalidate(); };
  }, [db, id, invalidate]);

  const refresh = useCallback(async function synchronize(): Promise<void> {
    if (!ready || !id || offline || getOffline() || writing.current || !mounted.current) return;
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
      const local = pending.current;
      if (!local || run !== generation.current) return;
      const server = current.current[key];
      if (versions[key] && server?.version !== versions[key]) return;
      const decision = photoDecision(local, server);
      if (decision === 'conflict') {
        setConflict(old => old?.local === local && old.server?.version === server?.version ? old : { local, server });
        return;
      }
      if (decision === 'send') {
        if (getOffline()) return;
        const result = await withBudgetSession(id, headers => apiRequest('/api/avatars/me', {
          headers: { ...headers, 'Content-Type': 'text/plain', 'X-Avatar-Version': local.version },
          method: local.image ? 'PUT' : 'DELETE', body: local.image || undefined,
        })) as Partial<Photo>;
        if (!mounted.current) return;
        const next = { ...current.current };
        if (result.version && result.image) next[key] = { version: result.version, image: result.image };
        else if (!local.image) delete next[key];
        else return;
        publish(next);
        await cache.current;
        if (pending.current !== local || run !== generation.current) {
          // A newer edit may have been queued while this upload was in flight.
          const newer = pending.current;
          if (newer && newer !== local && newer.version === local.version && !writing.current) {
            await store({ ...newer, version: next[key]?.version ?? 'none' });
          }
          return;
        }
      }
      if (!writing.current) await store();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && !retried.current) {
        retried.current = true;
        queued.current = true;
      }
    } finally {
      refreshing.current = false;
      if (queued.current) {
        queued.current = false;
        void synchronize();
      } else retried.current = false;
    }
  }, [id, key, offline, publish, ready, store, withBudgetSession]);

  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 150);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, [groups, invitations, links, refresh]);

  useEffect(() => {
    if (!edit || offline || conflict) return;
    const retry = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 60000);
    return () => clearInterval(retry);
  }, [conflict, edit, offline, refresh]);

  async function save(value?: Photo) {
    if (!id || !ready || writing.current) throw new Error('Unavailable');
    writing.current = true;
    invalidate();
    try {
      await store(value);
    } finally {
      writing.current = false;
      void refresh();
    }
  }

  async function change(jpeg: string | null, expected: string) {
    await save({ image: jpeg ?? '', version: pending.current?.version ?? expected });
  }

  async function resolve(local: boolean) {
    if (!conflict || pending.current !== conflict.local) return;
    await save(local ? { ...conflict.local, version: conflict.server?.version ?? 'none' } : undefined);
  }

  return <Context.Provider value={{ photos: previewPhotos(photos, key, edit), change, ready, conflict, resolve }}>
    {children}
  </Context.Provider>;
}
