"use client";

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";

export type Theme = "light" | "dark";

const STORAGE_KEY = "pm-theme";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  setTheme: () => {},
});

// The theme lives outside React: the blocking `theme-init` script in the root
// layout reads localStorage and puts the `dark` class on <html> before hydration,
// so React must *subscribe* to that external store rather than mirror it into
// state from an effect. Subscribers are notified explicitly by setTheme().
const listeners = new Set<() => void>();

function subscribe(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  return () => { listeners.delete(onStoreChange); };
}

/**
 * Reads the persisted theme, falling back to the class the init script applied.
 * @returns {Theme} Current theme
 */
function getSnapshot(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    // localStorage can throw in private/blocked contexts — fall through.
  }
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/**
 * @returns {Theme} Default used for SSR and the hydration pass
 */
function getServerSnapshot(): Theme {
  return "dark";
}

/**
 * Applies light/dark theme class on document root and persists preference.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setTheme = useCallback((next: Theme) => {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Persisting is best-effort; the class below still applies the theme.
    }
    document.documentElement.classList.toggle("dark", next === "dark");
    for (const listener of listeners) listener();
  }, []);

  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}

/**
 * @returns {ThemeContextValue} Current theme and setter
 */
export function useTheme() {
  return useContext(ThemeContext);
}
