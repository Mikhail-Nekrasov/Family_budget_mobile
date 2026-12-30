export type MessageTone = 'info' | 'warning' | 'error' | 'success';

export function syncMessage(phase: string, offline: boolean, signIn: boolean): {
  disconnected: boolean; tone: MessageTone;
} {
  const disconnected = !signIn && (phase === 'offline' ||
    (offline && (phase === 'retrying' || phase === 'failed')));
  if (disconnected) return { disconnected, tone: 'info' };
  if (signIn || ['retrying', 'conflict', 'legacy'].includes(phase)) return { disconnected, tone: 'warning' };
  return { disconnected, tone: phase === 'failed' ? 'error' : 'info' };
}
