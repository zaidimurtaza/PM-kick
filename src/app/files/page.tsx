"use client";

import { Suspense } from "react";
import { FilesBrowser } from "@/components/files-browser";
import { PageShell } from "@/components/page-shell";
import { LoadingState } from "@/components/ui";
import { PAGE_META } from "@/lib/page-meta";

export default function FilesPage() {
  return (
    <PageShell meta={PAGE_META.files} fullBleed>
      <Suspense fallback={<LoadingState />}>
        <FilesBrowser />
      </Suspense>
    </PageShell>
  );
}
