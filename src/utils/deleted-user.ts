export function isDeletedUser(name?: string | null) {
  return /^(?:Deleted-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|Deleted Account)$/i.test(name?.trim() ?? '');
}
