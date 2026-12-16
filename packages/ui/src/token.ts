/**
 * Holds the signed-in user's access token in memory only. It is not written to browser
 * storage, so it disappears when the tab closes and cannot be read by other scripts
 * that persist across visits.
 */
export interface TokenStore {
  get(): string | null;
  /** Stores a token. Throws RangeError for an empty value. */
  set(token: string): void;
  clear(): void;
  /** Calls the listener after every change. Returns a function that unsubscribes. */
  subscribe(listener: () => void): () => void;
}

export function createTokenStore(): TokenStore {
  let current: string | null = null;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of listeners) listener();
  };

  return {
    get: () => current,
    set(token) {
      const trimmed = token.trim();
      if (trimmed.length === 0) throw new RangeError("token is empty");
      current = trimmed;
      notify();
    },
    clear() {
      current = null;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
