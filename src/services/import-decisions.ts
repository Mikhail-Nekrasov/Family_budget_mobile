export type ImportChoice = 'current' | 'file';
export type ImportConflict = {
  kind: 'account' | 'category' | 'entry' | 'transfer';
  syncId: string;
};

export function importDecisions<T extends ImportConflict>(
  conflicts: readonly T[], previous: readonly ImportChoice[], choice: ImportChoice, all: boolean,
) {
  if (previous.length >= conflicts.length) throw new RangeError('No unresolved conflict');
  const end = all ? conflicts.length : previous.length + 1;
  return [...previous, ...Array<ImportChoice>(end - previous.length).fill(choice)];
}
