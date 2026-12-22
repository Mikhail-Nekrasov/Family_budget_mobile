import { apiRequest } from '@/api/api-client';

type Scope = { groupId: number; version?: number; entryId?: number; nativeGroup?: boolean };
type Fields = { amount: string; targetAmount: string; dateTime: string; description: string };
type PersonalAccounts = { fromAccountSyncId: string; toAccountSyncId: string };
type GroupAccounts = { fromAccountId: number; toAccountId: number };

export async function writeOnlineTransfer(
  syncId: string,
  command: string,
  headers: Record<string, string>,
  options: {
    action: 'save' | 'delete';
    fields?: Fields;
    accounts?: PersonalAccounts | GroupAccounts;
    version?: number;
    occurredAt: string;
    scope?: Scope;
  },
) {
  const { action, fields, accounts, version, occurredAt, scope } = options;
  const method = action === 'delete' || version === undefined ? 'POST' : 'PUT';
  const mutation = action === 'delete' ? { syncId, expectedVersion: version }
    : { syncId, expectedVersion: version, ...fields, ...accounts };

  if (!scope) {
    const eventTime = version === undefined ? { createdAt: occurredAt, occurredAt } : { occurredAt };
    await apiRequest(`/api/sync/timed/transfers/${command}${action === 'delete' ? '/delete' : ''}`,
      { method, headers, body: JSON.stringify({ mutation, eventTime }) });
    return;
  }

  const base = `/api/groups/${scope.groupId}${scope.entryId == null && !scope.nativeGroup ? '/cross-budget' : ''}/transfers`;
  const operation = version === undefined ? '' : `/${scope.entryId ?? syncId}`;
  const deletion = action === 'delete' ? '/delete' : '';
  const result = await apiRequest(`${base}${operation}${deletion}/commands/${command}`, {
    method, headers, body: JSON.stringify(mutation),
  });
  if (action === 'delete' && result && typeof result === "object" && "deleted" in result && result.deleted === false) throw new Error('Transfer changed before deletion');
}
