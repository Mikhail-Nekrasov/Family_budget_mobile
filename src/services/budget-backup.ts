import type { Language } from '@/i18n/languages';

export const tables = ['accounts', 'categories', 'entries', 'transfers'] as const;
export type Table = typeof tables[number];
export const columns = {
  accounts: ['name', 'description', 'currency_code', 'opening_balance_minor', 'icon_key', 'icon_color', 'is_hidden', 'archived_at'],
  categories: ['name', 'type', 'icon_key', 'icon_color', 'default_key', 'name_overrides_json'],
  entries: ['title', 'type', 'amount_minor', 'date_time', 'description', 'account_sync_id', 'category_sync_id'],
  transfers: ['from_account_sync_id', 'to_account_sync_id', 'amount_minor', 'target_amount_minor',
    'source_currency_code', 'target_currency_code', 'date_time', 'description'],
} as const;
export type Row = { sync_id: string; [key: string]: string | number | null };
export type Budget = Record<Table, Row[]>;
export type Leg = { sync_id: string; account_sync_id: string; delta_minor: number; date_time: string; description: string | null };
export class BackupBalanceError extends Error {
  constructor() { super('Invalid budget backup: balance mismatch'); }
}

export type Backup = Budget & {
  format: 'FamilyBudget'; version: 1 | 2; owner: string; created: string;
  settings: { currency: string; language: Language; photo: string | null };
  balances: Record<string, number>; groups: unknown[]; external: (Omit<Leg, 'sync_id'> & { sync_id?: string })[];
};
type Rules = {
  currency: (s: string) => boolean;
  language: (s: string) => boolean;
  category: (key: string, type: string) => boolean;
  date: (value: Date) => boolean;
};

function ensure(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid budget backup');
}

function label(value: unknown, length = 255): asserts value is string {
  ensure(typeof value === 'string' && value.trim() && value.length <= length && !value.includes('\0'));
}

export function parseBackup(text: string, rules: Rules): Backup {
  const data: Backup = JSON.parse(text);
  ensure(data?.format === 'FamilyBudget' && (data.version === 1 || data.version === 2) && Array.isArray(data.groups) && Array.isArray(data.external));
  label(data.owner, 128);
  ensure(typeof data.created === 'string' && new Date(data.created).toISOString() === data.created);
  const { currency, language, photo } = data.settings;
  ensure(typeof currency === 'string' && rules.currency(currency) && typeof language === 'string' && rules.language(language));
  ensure(photo === null || (typeof photo === 'string' && photo.length <= 100000 && photo.length % 4 === 0
    && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(photo)));
  const accounts = new Map<string, Row>();
  const categories = new Map<string, Row>();
  const defaults = new Set<string>();
  for (const table of tables) {
    const ids = new Set<string>();
    ensure(Array.isArray(data[table]));
    for (const row of data[table]) {
      const id = row.sync_id;
      ensure(typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) && !ids.has(id));
      ids.add(id);
      ensure(Object.keys(row).length === columns[table].length + 1);
      for (const key of columns[table]) {
        const value = row[key];
        ensure(Object.prototype.hasOwnProperty.call(row, key));
        if (key === 'description') {
          ensure(value === null || (typeof value === 'string' && value.length <= 10000 && !value.includes('\0')));
        } else if (key === 'archived_at') {
          ensure(value === null || (typeof value === 'string' && value.length < 48 && Number.isFinite(Date.parse(value))));
        } else if (key === 'icon_color') {
          ensure(value === null || (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)));
        } else if (key === 'is_hidden') ensure(value === 0 || value === 1);
        else if (key.endsWith('_minor')) ensure(typeof value === 'number' && Number.isSafeInteger(value)
          && (key === 'opening_balance_minor' || value > 0));
        else if (key === 'default_key') {
          if (value !== null) {
            label(value);
            ensure(rules.category(value, String(row.type)) && !defaults.has(value));
            defaults.add(value);
          }
        } else if (key === 'name_overrides_json') {
          label(value, 12000);
          const names = JSON.parse(value);
          ensure(names && typeof names === 'object' && !Array.isArray(names));
          for (const [lang, name] of Object.entries(names)) {
            ensure(rules.language(lang));
            label(name);
          }
        } else {
          label(value, key === 'icon_key' && table === 'accounts' ? 64 : 255);
          if (key.endsWith('currency_code')) ensure(rules.currency(value));
          if (key === 'type') ensure(value === 'EXPENSE' || value === 'INCOME');
          if (key === 'date_time') {
            const iso = table === 'entries' ? value + '.000Z' : value;
            ensure(new Date(iso).toISOString() === iso && rules.date(new Date(value)));
          }
        }
      }
      if (table === 'accounts') {
        ensure(Number.isSafeInteger(data.balances[id]));
        accounts.set(id, row);
      }
      if (table === 'categories') categories.set(id, row);
      if (table === 'entries') {
        ensure(accounts.has(String(row.account_sync_id)) && categories.get(String(row.category_sync_id))?.type === row.type);
      }
      if (table === 'transfers') {
        ensure(row.from_account_sync_id !== row.to_account_sync_id
          && accounts.get(String(row.from_account_sync_id))?.currency_code === row.source_currency_code
          && accounts.get(String(row.to_account_sync_id))?.currency_code === row.target_currency_code
          && (row.source_currency_code !== row.target_currency_code || row.amount_minor === row.target_amount_minor));
      }
    }
  }
  const totals = new Map(data.accounts.map(a => [a.sync_id, BigInt(Number(a.opening_balance_minor))]));
  function add(id: string, amount: bigint) {
    totals.set(id, totals.get(id)! + amount);
  }
  for (const e of data.entries) add(String(e.account_sync_id), BigInt(Number(e.amount_minor)) * (e.type === 'EXPENSE' ? -1n : 1n));
  for (const t of data.transfers) {
    add(String(t.from_account_sync_id), -BigInt(Number(t.amount_minor)));
    add(String(t.to_account_sync_id), BigInt(Number(t.target_amount_minor)));
  }
  const transferIds = new Set(data.transfers.map(t => t.sync_id));
  for (const leg of data.external) {
    ensure(leg && accounts.has(leg.account_sync_id) && Number.isSafeInteger(leg.delta_minor) && leg.delta_minor !== 0);
    ensure(typeof leg.date_time === 'string' && new Date(leg.date_time).toISOString() === leg.date_time);
    ensure(leg.description === null || (typeof leg.description === 'string' && leg.description.length <= 10000 && !leg.description.includes('\0')));
    if (data.version === 2 || leg.sync_id !== undefined) {
      ensure(typeof leg.sync_id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(leg.sync_id)
        && !transferIds.has(leg.sync_id));
      transferIds.add(leg.sync_id);
    }
    add(leg.account_sync_id, BigInt(leg.delta_minor));
  }
  for (const [id, value] of totals) if (value !== BigInt(data.balances[id])) throw new BackupBalanceError();
  return data;
}

export type Change = { table: Table; incoming: Row; current?: Row };
export type Plan = { additions: Change[]; conflicts: Change[]; skipped: number; mapped: Budget };

export async function planImport(file: Backup, target: string, local: Budget,
  digest: (value: string) => Promise<string>): Promise<Plan> {
  const mapped: Budget = { accounts: [], categories: [], entries: [], transfers: [] };
  const plan: Plan = { mapped, additions: [], conflicts: [], skipped: 0 };
  const defaults = new Map(local.categories.filter(r => r.default_key).map(r => [r.default_key, r.sync_id]));
  const refs = { accounts: new Map<string, string>(), categories: new Map<string, string>() };
  for (const table of tables) {
    const existing = new Map(local[table].map(r => [r.sync_id, r]));
    const used = new Set<string>();
    for (let start = 0; start < file[table].length; start += 64) {
      const batch = await Promise.all(file[table].slice(start, start + 64).map(async source => {
        const row: Row = { ...source };
        const standard = table === 'categories' && row.default_key !== null && defaults.get(row.default_key);
        if (standard) row.sync_id = standard;
        else if (file.owner !== target) {
          const hex = await digest(JSON.stringify(['FamilyBudget/v1', file.owner, target, table, row.sync_id]));
          row.sync_id = [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16),
            'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
        }
        if (table === 'accounts' || table === 'categories') refs[table].set(source.sync_id, row.sync_id);
        for (const key of columns[table]) {
          if (key.endsWith('_sync_id')) {
            const id = refs[key === 'category_sync_id' ? 'categories' : 'accounts'].get(String(row[key]));
            ensure(id);
            row[key] = id;
          }
        }
        return row;
      }));
      for (const incoming of batch) {
        ensure(!used.has(incoming.sync_id));
        used.add(incoming.sync_id);
        mapped[table].push(incoming);
        const current = existing.get(incoming.sync_id);
        if (!current) plan.additions.push({ table, incoming });
        else {
          for (const key of ['currency_code', 'opening_balance_minor', 'type', 'default_key']) {
            ensure(current[key] === incoming[key]);
          }
          if (columns[table].every(k => current[k] === incoming[k])) plan.skipped++;
          else plan.conflicts.push({ table, incoming, current });
        }
      }
    }
  }
  return plan;
}

// Apply deltas to existing balances. This preserves unrelated and cross-budget transactions.
export function balanceChanges(changes: Change[]) {
  const result = new Map<string, bigint>();
  function add(id: string | number | null, delta: bigint) {
    const key = String(id);
    result.set(key, (result.get(key) ?? 0n) + delta);
  }
  for (const { table, current, incoming } of changes) {
    for (const row of [current, incoming]) {
      if (!row || (table !== 'entries' && table !== 'transfers')) continue;
      const sign = row === current ? -1n : 1n;
      const amount = sign * BigInt(Number(row.amount_minor));
      if (table === 'entries') add(row.account_sync_id, row.type === 'INCOME' ? amount : -amount);
      else {
        add(row.from_account_sync_id, -amount);
        add(row.to_account_sync_id, sign * BigInt(Number(row.target_amount_minor)));
      }
    }
  }
  return result;
}
