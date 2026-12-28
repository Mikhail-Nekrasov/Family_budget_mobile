// Only keys, never form fields, credentials or invitation URLs.
const active = new Set<string>();
const listeners = new Set<() => void>();
function notify() {
  for (const listener of listeners) listener();
}
export function subscribeSaves(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function saving(key: string) {
  return active.has(key);
}
export function beginSave(key: string, visible: () => boolean) {
  if (!visible() || active.has(key)) return;
  active.add(key);
  notify();
  let finished = false;
  return {
    visible,
    finish() {
      if (finished) return;
      finished = true;
      active.delete(key);
      notify();
    },
  };
}
