/**
 * Safe storage wrapper for HtmlService iframe environments
 * (script.googleusercontent.com) where browsers with strict third-party
 * storage blocking may throw on window.localStorage access.
 * Falls back to an in-memory Map so theme, user, and config state never crash.
 */
const memoryStore = new Map<string, string>();

export const safeStorage = {
  getItem(key: string): string | null {
    try {
      const val = window.localStorage.getItem(key);
      if (val !== null) return val;
    } catch {
      // Third-party iframe storage blocked; fall back to in-memory Map
    }
    return memoryStore.get(key) ?? null;
  },

  setItem(key: string, value: string): void {
    memoryStore.set(key, value);
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Third-party iframe storage blocked; value remains in memoryStore
    }
  },

  removeItem(key: string): void {
    memoryStore.delete(key);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Third-party iframe storage blocked; removed from memoryStore
    }
  },
};
