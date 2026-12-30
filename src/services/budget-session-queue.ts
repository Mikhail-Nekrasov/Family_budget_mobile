export function createBudgetSessionQueue() {
  let tail = Promise.resolve();

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = tail.then(work);
    tail = result.then(() => undefined, () => undefined);
    return result;
  }

  // Auth changes wait for work already accepted, never for requests submitted later.
  return Object.assign(enqueue, { settled: () => tail });
}
