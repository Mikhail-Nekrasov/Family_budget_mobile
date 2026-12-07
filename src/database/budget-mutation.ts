import type { SQLiteDatabase } from 'expo-sqlite';

const listeners = new WeakMap<SQLiteDatabase, Set<() => void>>();

export function subscribeToBudgetMutations(database: SQLiteDatabase, listener: () => void) {
  const subscribers = listeners.get(database) ?? new Set<() => void>();
  listeners.set(database, subscribers);
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}

export function publishBudgetMutation(database: SQLiteDatabase) {
  listeners.get(database)?.forEach((listener) => listener());
}

export async function runBudgetMutation(
  database: SQLiteDatabase,
  mutate: Parameters<SQLiteDatabase['withExclusiveTransactionAsync']>[0],
) {
  await database.withExclusiveTransactionAsync(mutate);
  publishBudgetMutation(database);
}
