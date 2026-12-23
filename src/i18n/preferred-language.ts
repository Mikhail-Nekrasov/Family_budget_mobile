export function preferredLanguage<T extends string>(
  supported: readonly T[], fallback: T, tags: readonly string[],
): T {
  for (const tag of tags) {
    const base = tag.split(/[-_]/, 1)[0].toLowerCase();
    const match = supported.find(code => code === base);
    if (match) return match;
  }
  return fallback;
}
