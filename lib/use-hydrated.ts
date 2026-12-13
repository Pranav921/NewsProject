import { useSyncExternalStore } from "react";

const noop = () => () => {};

// False in the server's HTML and until React has hydrated it, then true.
export function useHydrated() {
  return useSyncExternalStore(noop, () => true, () => false);
}
