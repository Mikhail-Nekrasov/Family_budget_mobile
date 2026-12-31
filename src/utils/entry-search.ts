import type { Entry } from '@/models/entry';

export type EntryOrder = 'newest' | 'oldest' | 'largest' | 'smallest';

const cycle: Record<EntryOrder, EntryOrder> = {
  newest: 'oldest', oldest: 'largest', largest: 'smallest', smallest: 'newest',
};

export function nextEntryOrder(order: EntryOrder) {
  return cycle[order];
}

export function resetCaption(label: string, parts: (string | false | undefined)[]) {
  const active = parts.filter(Boolean).join(' · ').toLowerCase();
  return active ? label + ' (' + active + ')' : label;
}

export function normalizeSearch(text: string) {
  return text.toLowerCase().replace(/ё/g, 'е').trim().replace(/\s+/g, ' ');
}

export function matchesSearch(entry: Pick<Entry, 'title' | 'description'>, words: readonly string[]) {
  const text = normalizeSearch(entry.title + ' ' + (entry.description ?? ''));
  return words.every(word => text.includes(word));
}

// SQLite's default LIKE folds only ASCII. Escape GLOB syntax and spell out
// both cases for simple letters. The JS check remains authoritative.
export function exactSearch(query: string) {
  const words = query.split(' ');
  return words.length <= 8 && words.every(word => word.length <= 64 && /^[a-zа-я0-9 .,_%-]*$/.test(word));
}

export function searchPatterns(query: string) {
  return query.split(' ').filter(Boolean).slice(0, 8).map(word => {
    let pattern = '*';
    for (const ch of [...word].slice(0, 64)) {
      if (ch === 'е') pattern += '[еЕёЁ]';
      else if ('[*?'.includes(ch)) pattern += '[' + ch + ']';
      else if (ch === 'i') pattern += '[Iiİ]';
      else if (ch === 'k') pattern += '[KkK]';
      else if (ch === 'å') pattern += '[ÅåÅ]';
      else if (/^[a-zа-яà-öø-þ0-9]$/.test(ch)) pattern += '[' + ch + ch.toUpperCase() + ']';
      else if (ch.charCodeAt(0) < 128) pattern += ch;
      else break;
    }
    return pattern + '*';
  }).filter(pattern => pattern !== '**');
}

export function orderEntries(entries: Entry[], order: EntryOrder, values?: ReadonlyMap<string, number>) {
  if (order === 'newest') return entries;
  const byDate = order === 'oldest';
  return [...entries].sort((a, b) => {
    if (!byDate) {
      const x = values?.get(a.syncId);
      const y = values?.get(b.syncId);
      if (x != null && y != null && x !== y) return order === 'largest' ? y - x : x - y;
      if ((x == null) !== (y == null)) return x == null ? 1 : -1;
    }
    const date = a.dateTime < b.dateTime ? -1 : a.dateTime > b.dateTime ? 1 : 0;
    return (byDate ? date : -date) || a.syncId.localeCompare(b.syncId);
  });
}
