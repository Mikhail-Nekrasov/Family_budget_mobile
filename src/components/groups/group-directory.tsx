import { useSQLiteContext } from 'expo-sqlite';
import { readGroupCache } from '@/services/group-snapshot-cache';
import { cachedDirectory, createPreviewCache } from '@/services/group-display';
import { ApiError } from '@/api/api-error';
import { summarizeInbox, liveLinks } from '@/services/group-inbox';
import { useOffline } from '@/hooks/use-offline';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { getGroupOrder, getGroupDirectory, getGroupInbox, type Group, type GroupInbox, type OwnedLink, type GroupMember, type GroupOrder } from '@/api/api-groups';
import { useBudgetAuth } from '@/components/budget-auth';

export type GroupDirectoryItem = Group & { members: GroupMember[] };
type Directory = { groups: GroupDirectoryItem[]; order: GroupOrder };
type DirectoryContext = Directory & GroupInbox & {
  ready: boolean;
  localReady: boolean;
  previews: ReturnType<typeof createPreviewCache>;
  preferences: ReadonlyMap<number, boolean>;
  rememberPreference: (id: number, enabled: boolean) => void;
  requests: OwnedLink[];
  inboxCount: number;
  inboxFailed: boolean;
  inboxReady: boolean;
  invalidateInbox: (linkId?: number) => void;
  loading: boolean; failed: boolean; refresh: () => Promise<void>; setOrder: (order: GroupOrder) => void; waitForRefresh: () => Promise<void>; refreshInvitations: () => Promise<void>; removeInvitation: (id: number) => void };
const Context = createContext<DirectoryContext | null>(null);
const empty: Directory = { groups: [], order: { active: [], archived: [] } };

export function GroupDirectoryProvider({ children }: PropsWithChildren) {
  const { user, needsSignIn } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  return <DirectoryProvider key={userId} userId={userId}>{children}</DirectoryProvider>;
}

function DirectoryProvider({ children, userId }: PropsWithChildren<{ userId?: string }>) {
  const offline = useOffline();
  const { withBudgetSession } = useBudgetAuth();
  const database = useSQLiteContext();
  const [previews] = useState(createPreviewCache);
  const [directory, setDirectory] = useState(empty);
  const [loadedProfile, setLoadedProfile] = useState<typeof userId>();
  const [ready, setReady] = useState(false);
  const [preferences, setPreferences] = useState<ReadonlyMap<number, boolean>>(() => new Map());
  const rememberPreference = useCallback((id: number, enabled: boolean) => {
    setPreferences(previous => previous.get(id) === enabled ? previous : new Map(previous).set(id, enabled));
  }, []);
  const received = useRef(false);
  const orderVersion = useRef(0);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    void readGroupCache(database).then(cache => {
      if (!live || !cache) return;
      if (!received.current && cache.groups.length) {
        const groups = cachedDirectory(cache.groups);
        setDirectory(old => ({ ...old, groups }));
        setReady(true);
      }
      setPreferences(previous => {
        const values = new Map(previous);
        for (const { source } of cache.groups) {
          if (!values.has(source.group.id)) values.set(source.group.id, source.showInPersonalBudget);
        }
        return values;
      });
    }).catch(() => { /* An unreadable snapshot must not prevent a network refresh. */ })
      .finally(() => { if (live) setLoadedProfile(userId); });
    return () => { live = false; };
  }, [database, userId]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);

  const [inbox, setInbox] = useState<GroupInbox>({ invitations: [], links: [] });
  const [inboxFailed, setInboxFailed] = useState(false);
  const [inboxReady, setInboxReady] = useState(false);
  const inboxFlight = useRef<Promise<void> | null>(null);
  const refreshInvitations = useCallback(() => {
    if (offline || !userId) return Promise.resolve();
    if (inboxFlight.current) return inboxFlight.current;
    const task = withBudgetSession(userId, () => getGroupInbox()).then(result => {
      if (inboxFlight.current !== task) return;
      setInbox({ ...result, links: liveLinks(result.links, Date.now()) });
      setInboxReady(true);
      setInboxFailed(false);
    }, () => {
      if (inboxFlight.current === task) setInboxFailed(true);
    }).finally(() => {
      if (inboxFlight.current === task) inboxFlight.current = null;
    });
    inboxFlight.current = task;
    return task;
  }, [offline, userId, withBudgetSession]);

  function invalidateInbox(linkId?: number) {
    inboxFlight.current = null;
    if (linkId !== undefined) setInbox(old => ({ ...old, links: old.links.filter(row => row.link.id !== linkId) }));
  }

  function removeInvitation(id: number) {
    invalidateInbox();
    setInbox(old => ({ ...old, invitations: old.invitations.filter(item => item.id !== id) }));
  }

  useEffect(() => {
    if (!inbox.links.length) return;
    const expiry = Math.min(...inbox.links.map(row => row.link.expires));
    const timer = setTimeout(() => {
      setInbox(old => ({ ...old, links: liveLinks(old.links, Date.now()) }));
    }, Math.max(0, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [inbox.links]);

  const { requests, inboxCount } = summarizeInbox(inbox);
  const inFlight = useRef<Promise<void> | null>(null);
  const refresh = useCallback(() => {
    if (offline || !userId) return Promise.resolve();
    if (inFlight.current) return inFlight.current;

    const current = ++generation.current;
    setLoading(true);
    setFailed(false);
    void refreshInvitations();
    const version = orderVersion.current;
    const request = withBudgetSession(userId, async () => {
      const [groups, order] = await Promise.all([
        getGroupDirectory(), getGroupOrder().catch(() => undefined),
      ]);
      return { groups, order };
    }).then(({ groups, order }) => {
      if (current !== generation.current) return;
      received.current = true;
      const useOrder = version === orderVersion.current;
      setDirectory(old => ({ groups, order: useOrder && order ? order : old.order }));
      setReady(true);
      if (!order) setFailed(true);
    }, error => {
      if (current !== generation.current) return;
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        received.current = true;
        setDirectory(empty);
        setPreferences(new Map());
        previews.clear();
      }
      setFailed(true);
    }).finally(() => {
      if (inFlight.current === request) inFlight.current = null;
      if (current === generation.current) setLoading(false);
    });
    inFlight.current = request;
    return request;
  }, [offline, userId, withBudgetSession, refreshInvitations, previews]);

  useEffect(() => () => {
    inboxFlight.current = null;
    ++generation.current;
    inFlight.current = null;
  }, []);

  const waitForRefresh = useCallback(() => inFlight.current ?? Promise.resolve(), []);
  const setOrder = (order: GroupOrder) => {
    ++orderVersion.current;
    setDirectory(current => ({ ...current, order }));
  };
  return <Context.Provider value={{ ...directory, ready, localReady: !userId || loadedProfile === userId, preferences, rememberPreference, previews, ...inbox, requests, inboxCount, inboxReady, inboxFailed, invalidateInbox, loading, failed, refresh, setOrder, waitForRefresh, refreshInvitations, removeInvitation }}>{children}</Context.Provider>;
}

export function useGroupDirectory() {
  const directory = useContext(Context);
  if (!directory) throw new Error('GroupDirectoryProvider is missing');
  return directory;
}
