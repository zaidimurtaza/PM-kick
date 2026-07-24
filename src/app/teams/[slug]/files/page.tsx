"use client";

import { FilesBrowser } from "@/components/files-browser";
import { PageShell } from "@/components/page-shell";
import { useParams } from "next/navigation";

export default function TeamFilesPage() {
  const { slug } = useParams<{ slug: string }>();

  return (
    <PageShell
      meta={{
        title: "Files",
        subtitle: slug,
        guide: "Team-scoped documents and media.",
        steps: ["Upload specs, decks, and recordings", "Organize in subfolders"],
      }}
      fullBleed
    >
      <FilesBrowser teamSlug={slug} />
    </PageShell>
  );
}
