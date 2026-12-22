import { useOffline } from '@/hooks/use-offline';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { getGroupOrder, groupMembers, listGroupInvitations, listGroups, type Group, type GroupInvitation, type GroupMember, type GroupOrder } from '@/api/api-groups';
import { useBudgetAuth } from '@/components/budget-auth';

export type GroupDirectoryItem = Group & { members: GroupMember[] };
type Directory = { groups: GroupDirectoryItem[]; invitations: GroupInvitation[]; order: GroupOrder };
type DirectoryContext = Directory & { loading: boolean; failed: boolean; refresh: () => Promise<void>; setOrder: (order: GroupOrder) => void; waitForRefresh: () => Promise<void>; refreshInvitations: () => Promise<void>; removeInvitation: (id: number) => void };
const Context = createContext<DirectoryContext | null>(null);
const empty: Directory = { groups: [], invitations: [], order: { active: [], archived: [] } };

export function GroupDirectoryProvider({ children }: PropsWithChildren) {
  const { user, needsSignIn } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  return <DirectoryProvider key={userId} userId={userId}>{children}</DirectoryProvider>;
}

function DirectoryProvider({ children, userId }: PropsWithChildren<{ userId?: string }>) {
  const offline = useOffline();
  const { withBudgetSession } = useBudgetAuth();
  const [directory, setDirectory] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);

  const inFlight = useRef<Promise<void> | null>(null);
  const refresh = useCallback(() => {
    if (offline || !userId) return Promise.resolve();
    if (inFlight.current) return inFlight.current;

    const current = ++generation.current;
    setLoading(true);
    setFailed(false);
    const request = withBudgetSession(userId, async () => {
      const [groups, invitations, order] = await Promise.all([listGroups(), listGroupInvitations(), getGroupOrder()]);
      const items = await Promise.all(groups.map(async (group) => ({ ...group, members: await groupMembers(group.id) })));
      return { groups: items, invitations, order };
    }).then((result) => {
      if (current === generation.current) setDirectory(result);
    }, () => {
      if (current === generation.current) setFailed(true);
    }).finally(() => {
      if (inFlight.current === request) inFlight.current = null;
      if (current === generation.current) setLoading(false);
    });
    inFlight.current = request;
    return request;
  }, [offline, userId, withBudgetSession]);

  const refreshInvitations = useCallback(async () => {
    if (offline || !userId) return;
    try {
      await withBudgetSession(userId, async () => {
        const invitations = await listGroupInvitations();
        setDirectory((current) => ({ ...current, invitations }));
      });
    } catch {
      // The last known invitation count stays visible until the next successful refresh.
    }
  }, [offline, userId, withBudgetSession]);
  const removeInvitation = (id: number) => setDirectory((current) => ({
    ...current, invitations: current.invitations.filter((invitation) => invitation.id !== id),
  }));

  useEffect(() => () => {
    ++generation.current;
    inFlight.current = null;
  }, []);

  const waitForRefresh = useCallback(() => inFlight.current ?? Promise.resolve(), []);
  const setOrder = (order: GroupOrder) => setDirectory((current) => ({ ...current, order }));
  return <Context.Provider value={{ ...directory, loading, failed, refresh, setOrder, waitForRefresh, refreshInvitations, removeInvitation }}>{children}</Context.Provider>;
}

export function useGroupDirectory() {
  const directory = useContext(Context);
  if (!directory) throw new Error('GroupDirectoryProvider is missing');
  return directory;
}
