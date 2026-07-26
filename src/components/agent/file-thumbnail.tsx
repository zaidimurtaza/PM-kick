"use client";

import { useState } from "react";
import { FileImage } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Returns true when a file should render as an image thumbnail.
 * @param {string | undefined} mime - MIME type
 * @param {string | undefined} name - Filename
 */
export function isImageFile(mime?: string, name?: string): boolean {
  if (mime?.startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|bmp|avif|heic|heif)$/i.test(name ?? "");
}

/**
 * Inline-safe image thumbnail from the workspace files content API.
 */
export function FileThumbnail({
  fileId,
  name,
  className,
  iconClassName,
}: {
  fileId: string;
  name: string;
  className?: string;
  iconClassName?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className={cn("flex items-center justify-center bg-muted", className)}>
        <FileImage size={18} className={cn("text-muted-foreground", iconClassName)} />
      </div>
    );
  }

  return (
    <img
      src={`/api/files/${fileId}/content`}
      alt={name}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn("object-cover", className)}
    />
  );
}
