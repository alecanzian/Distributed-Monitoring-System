/** Thrown when the other side answers and refuses (for example an unknown or used token). Not retried. */
export class RefusedError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "RefusedError";
  }
}

/** Run a task until it succeeds, waiting between attempts. Refusals are not retried. */
export async function retry<T>(label: string, task: () => Promise<T>, delayMs = 5_000): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (err) {
      if (err instanceof RefusedError) throw err;
      console.error(`${label}: attempt ${attempt} failed, retrying in ${delayMs} ms: ${(err as Error).message}`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
