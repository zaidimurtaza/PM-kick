"use client";

import { LoadingState } from "@/components/ui";
import { PageShell } from "@/components/page-shell";
import { PAGE_META } from "@/lib/page-meta";
import { useUser } from "@/components/user-context";
import { EmailPreferencesPanel } from "@/components/email-preferences";

/**
 * Personal email settings.
 *
 * Deliberately its own route rather than a section of /settings: that page is
 * gated on the `settings` capability, and these preferences belong to every
 * member, including viewers who can never open the admin screen.
 */
export default function NotificationSettingsPage() {
  const { loading } = useUser();
  if (loading) return <LoadingState />;

  return (
    <PageShell meta={PAGE_META.notifications} contentClassName="max-w-3xl">
      <EmailPreferencesPanel />
    </PageShell>
  );
}
