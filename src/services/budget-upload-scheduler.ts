export type BudgetUploadResult = 'complete' | 'more' | 'blocked';

const CHANGE_DELAY_MS = 250;
const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 60_000;

/** Keep one batch in flight and retry only while the device is available. */
export function createBudgetUploadScheduler(
  run: () => Promise<BudgetUploadResult>,
  shouldRetry: (error: unknown) => boolean,
) {
  let available = false;
  let running = false;
  let requested = false;
  let stopped = false;
  let disposed = false;
  let retryDelay = FIRST_RETRY_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function schedule(delay: number) {
    if (!available || stopped || running || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      void tick();
    }, delay);
  }

  function clearTimer() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  async function tick() {
    if (!available || stopped || running) return;
    running = true;
    requested = false;
    let nextDelay: number | undefined;
    try {
      const result = await run();
      retryDelay = FIRST_RETRY_MS;
      if (result === 'blocked') stopped = true;
      // Continue the backlog on the next timer turn. Debounce only fresh edits.
      if (result === 'more') nextDelay = 0;
      else if (requested) nextDelay = CHANGE_DELAY_MS;
    } catch (error) {
      if (shouldRetry(error)) {
        nextDelay = retryDelay;
        retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
      } else {
        stopped = true;
      }
    } finally {
      running = false;
      if (nextDelay !== undefined) schedule(nextDelay);
    }
  }

  return {
    setAvailable(next: boolean) {
      if (available === next || disposed) return;
      available = next;
      if (available) {
        requested = true;
        schedule(CHANGE_DELAY_MS);
      } else {
        clearTimer();
      }
    },
    wake() {
      if (stopped) return;
      requested = true;
      schedule(CHANGE_DELAY_MS);
    },
    retryNow(joinRunning = false) {
      if (running && joinRunning) return;
      if (stopped || disposed) return;
      clearTimer();
      requested = true;
      schedule(0);
    },
    resume() {
      if (disposed || !stopped) return;
      stopped = false;
      requested = true;
      schedule(CHANGE_DELAY_MS);
    },
    dispose() {
      disposed = true;
      stopped = true;
      clearTimer();
    },
  };
}

export function canRefreshBudget(status: { phase: string; checkingNetwork: boolean; conflicts: readonly unknown[] }) {
  return !status.checkingNetwork && status.conflicts.length === 0 &&
    ['waiting', 'offline', 'synced', 'pending', 'retrying', 'conflict'].includes(status.phase);
}

// Presentation only. Never hold the sync queue while the icon finishes.
export function createRefreshIndicator(show: (visible: boolean) => void, now = () => performance.now()) {
  let started: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (started === undefined) return;
    started = undefined;
    show(false);
  }
  return {
    begin() {
      if (started !== undefined) return false;
      started = now();
      show(true);
      return true;
    },
    finish() {
      if (started === undefined || timer !== undefined) return;
      const remaining = 500 - (now() - started);
      if (remaining > 0) timer = setTimeout(clear, remaining);
      else clear();
    },
    dispose: clear,
  };
}
