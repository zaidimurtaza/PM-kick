"use client";

import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";

export interface CurrentUser {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: string;
  orgRole?: string;
  team: string;
  tenantName?: string;
  teamIds?: string[];
  needsOnboarding?: boolean;
  isPlatformAdmin?: boolean;
}

interface UserContextValue {
  user: CurrentUser | null;
  loading: boolean;
  refresh: () => void;
}

const UserContext = createContext<UserContextValue>({ user: null, loading: true, refresh: () => {} });

export function UserProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const pathname = usePathname();

  // Re-validate against /api/me on first load, on explicit refresh(), and on
  // every route change — so the cached user can never go stale (e.g. after
  // onboarding completes) and drive a redirect loop. Route-change revalidation
  // is silent: it never flips `loading` back on, so navigation doesn't flash.
  useEffect(() => {
    let active = true;
    fetch("/api/me")
      .then(r => r.json())
      .then(data => {
        if (!active) return;
        if (data.needsOnboarding) {
          setUser({ id: "", tenantId: "", name: "", email: "", role: "viewer", team: "", needsOnboarding: true });
        } else if (data.id) {
          setUser(data);
        } else {
          setUser(null);
        }
        setLoading(false);
      })
      .catch(() => { if (active) { setUser(null); setLoading(false); } });
    return () => { active = false; };
  }, [tick, pathname]);

  const refresh = () => setTick(t => t + 1);

  return <UserContext.Provider value={{ user, loading, refresh }}>{children}</UserContext.Provider>;
}

export function useUser() { return useContext(UserContext); }
