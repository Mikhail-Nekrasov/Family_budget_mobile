export type Account = {
  syncId: string;
  serverId: number | null;
  serverVersion: number | null;

  name: string;
  ownerId?: number;
  ownerUsername?: string;
  balanceVisible?: boolean;
  filterAvailable?: boolean;
  description: string | null;

  currencyCode: string;
  iconKey: string;
  iconColor: string | null;

  openingBalanceMinor: number;
  balanceMinor: number;

  archivedAt: string | null;
  isHidden: 0 | 1;
};