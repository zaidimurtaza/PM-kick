"use client";

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "pulse:agent-rail-collapsed";

/**
 * Collapsed/expanded state for the conversation rail.
 *
 * localStorage is an external store, so React subscribes to it rather than
 * mirroring it into state from an effect — the same approach the theme
 * provider uses, and the reason this avoids a cascading render on mount.
 */
const listeners = new Set<() => void>();

function subscribe(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  return () => { listeners.delete(onStoreChange); };
}

function getSnapshot(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    // Blocked storage (private mode) — default to expanded.
    return false;
  }
}

/** Expanded during SSR and the hydration pass. */
function getServerSnapshot(): boolean {
  return false;
}

/**
 * @returns {[boolean, (next: boolean) => void]} Collapsed flag and setter
 */
export function useRailCollapsed(): [boolean, (next: boolean) => void] {
  const collapsed = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setCollapsed = useCallback((next: boolean) => {
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      // Persisting is best-effort; the notify below still updates this session.
    }
    for (const listener of listeners) listener();
  }, []);

  return [collapsed, setCollapsed];
}
