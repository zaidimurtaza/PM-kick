"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useUser } from "./user-context";
import { AppSidebar } from "./app-sidebar";
import { TopBar } from "./top-bar";
import { OnboardingChecklist } from "./onboarding-checklist";
import { LoadingState } from "./ui";

// "/" is the public website; it renders without the app shell.
const AUTH_PATHS = ["/", "/login", "/signup", "/onboarding", "/set-password", "/forgot-password", "/oauth/consent"];
// `/docs/*` is public marketing/help content — render it standalone, no app shell.
const AUTH_PREFIX = ["/invite/", "/docs"];

/**
 * Renders full app chrome or bare auth layout.
 */
export function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading } = useUser();

  const isAuthPage = AUTH_PATHS.includes(pathname)
    || AUTH_PREFIX.some(p => pathname.startsWith(p));

  const needsOnboarding = !!user && "needsOnboarding" in user && !!user.needsOnboarding;

  useEffect(() => {
    if (loading || isAuthPage) return;
    if (needsOnboarding) {
      router.replace("/onboarding");
    }
  }, [loading, needsOnboarding, isAuthPage, router]);

  if (isAuthPage) {
    return <>{children}</>;
  }

  // Don't render the app shell (and its data-fetching pages) for an org-less
  // user — show a loader until the redirect to /onboarding lands.
  if (!loading && needsOnboarding) {
    return <div className="app-shell"><LoadingState /></div>;
  }

  return (
    <div className="app-shell">
      <div className="app-window">
        <div className="app-inner">
          <AppSidebar />
          <div className="app-surface">
            <TopBar />
            <OnboardingChecklist />
            <main className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</main>
          </div>
        </div>
      </div>
    </div>
  );
}
