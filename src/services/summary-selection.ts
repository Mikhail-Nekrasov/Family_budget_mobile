export type SummarySelection = { includesPersonal: boolean; groupIds: number[] };

export function parseSummarySelection(value?: string): SummarySelection | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || !('includesPersonal' in parsed) ||
      typeof parsed.includesPersonal !== 'boolean' || !('groupIds' in parsed) ||
      !Array.isArray(parsed.groupIds) || !parsed.groupIds.every((id) => Number.isSafeInteger(id) && id > 0)) {
      return undefined;
    }
    return { includesPersonal: parsed.includesPersonal, groupIds: [...new Set<number>(parsed.groupIds)] };
  } catch {
    return undefined;
  }
}
