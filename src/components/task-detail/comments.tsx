"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquare, CornerDownLeft } from "lucide-react";
import { SectionTitle } from "@/components/ui";
import { UserAvatar } from "@/components/pm-badges";
import { Markdown } from "@/components/markdown";
import { TASK_URL_RE, extractTaskRefs, replaceTaskUrlsWithKeys, normalizeTaskRefsInMarkdown } from "@/lib/task-ref-utils";
import { resolveTaskKeys } from "@/components/task-detail/sync-links";
import { relativeTime } from "./util";
import type { CommentItem, MemberOption } from "./types";

const MAX_MENTION_RESULTS = 6;

/** An in-progress @mention: the query typed after `@` and where the `@` sits. */
interface Mention { start: number; query: string }

/**
 * Scans back from the caret for an active `@mention` token. The `@` must sit at
 * the start of the text or follow whitespace, and the query runs up to the caret
 * with no intervening whitespace. Returns null when the caret isn't in a mention.
 */
function findMention(text: string, caret: number): Mention | null {
  let i = caret - 1;
  while (i >= 0) {
    const ch = text[i]!;
    if (ch === "@") {
      const before = i === 0 ? " " : text[i - 1]!;
      return /\s/.test(before) ? { start: i, query: text.slice(i + 1, caret) } : null;
    }
    if (/\s/.test(ch)) return null; // whitespace ends the token
    i--;
  }
  return null;
}

/**
 * Comment thread plus composer. Bodies render through `Markdown` so task
 * references and @mentions become chips. The composer supports @mention
 * autocomplete over team `members`; a selection inserts the markdown token
 * `[Name](user:<id>)` that the server parses (to notify) and `Markdown` renders
 * as an @chip. Every role (viewers included) may comment.
 *
 * The list is *controlled* by the parent (`comments` prop) so a background poll
 * surfaces teammates' comments live; only the composer keeps local draft state,
 * so a refresh never wipes a half-typed comment. A successful post is handed
 * back through `onPosted` for the parent to merge.
 */
export function Comments({ slug, taskId, comments, members, onPosted }: {
  slug: string; taskId: string; comments: CommentItem[]; members: MemberOption[];
  onPosted: (comment: CommentItem) => void | Promise<void>;
}) {
  const [body, setBody] = useState("");
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState("");

  const taRef = useRef<HTMLTextAreaElement>(null);
  // A caret position to restore after a mention insert re-renders the textarea.
  const pendingCaret = useRef<number | null>(null);

  // Derived (never stored in an effect): the active mention + matching members.
  const mention = findMention(body, caret);
  const matches = mention
    ? members
        .filter(m => m.name.toLowerCase().includes(mention.query.toLowerCase()))
        .slice(0, MAX_MENTION_RESULTS)
    : [];
  const menuOpen = !!mention && !dismissed && matches.length > 0;
  const active = Math.min(activeIndex, Math.max(0, matches.length - 1));

  // Restore the caret into the textarea after an insert (DOM-only, no setState).
  useEffect(() => {
    if (pendingCaret.current != null && taRef.current) {
      taRef.current.focus();
      taRef.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  });

  const ordered = [...comments].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  function syncCaret(el: HTMLTextAreaElement) {
    setCaret(el.selectionStart ?? el.value.length);
  }

  function selectMention(m: MemberOption) {
    if (!mention) return;
    const token = `[${m.name}](user:${m.id})`;
    const next = `${body.slice(0, mention.start)}${token} ${body.slice(caret)}`;
    const nextCaret = mention.start + token.length + 1;
    setBody(next);
    setCaret(nextCaret);
    setActiveIndex(0);
    setDismissed(false);
    pendingCaret.current = nextCaret;
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (menuOpen) {
      if (e.key === "ArrowDown") { e.preventDefault(); setActiveIndex(i => (i + 1) % matches.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setActiveIndex(i => (i - 1 + matches.length) % matches.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); selectMention(matches[active]!); return; }
      if (e.key === "Escape") { e.preventDefault(); setDismissed(true); return; }
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); post(); }
  }

  /** On paste, replace task URLs with task keys so they render as badges. */
  async function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = e.clipboardData.getData("text/plain");
    if (!pasted) return;
    const ids: string[] = [];
    for (const m of pasted.matchAll(TASK_URL_RE)) ids.push(m[1]!);
    if (!ids.length) return;
    e.preventDefault();
    const idToKey = await resolveTaskKeys(ids);
    const normalized = replaceTaskUrlsWithKeys(pasted, idToKey);
    const el = taRef.current;
    if (!el) return;
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? start;
    const next = `${body.slice(0, start)}${normalized}${body.slice(end)}`;
    const nextCaret = start + normalized.length;
    setBody(next);
    setCaret(nextCaret);
    pendingCaret.current = nextCaret;
  }

  async function post() {
    let text = body.trim();
    if (!text || posting) return;

    const { ids } = extractTaskRefs(text);
    if (ids.length) {
      const idToKey = await resolveTaskKeys(ids);
      text = normalizeTaskRefsInMarkdown(text, idToKey);
    }

    setPosting(true);
    setError("");
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: text }),
    });
    setPosting(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(d.error || "Could not post comment."); return; }
    if (d.comment) {
      await onPosted(d.comment);
      setBody("");
      setCaret(0);
      setDismissed(false);
    }
  }

  return (
    <section className="p-5">
      <SectionTitle>Comments{comments.length > 0 ? ` (${comments.length})` : ""}</SectionTitle>

      {comments.length === 0 ? (
        <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
          <MessageSquare size={15} /> No comments yet. Start the discussion below.
        </div>
      ) : (
        <ul className="space-y-4">
          {ordered.map(c => (
            <li key={c.id} className="flex gap-3">
              <UserAvatar name={c.authorName === "Unknown" ? null : c.authorName} userId={c.authorId} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-medium text-foreground">{c.authorName}</span>
                  <span className="text-xs text-muted-foreground">{relativeTime(c.createdAt)}</span>
                </div>
                <Markdown className="mt-0.5">{c.body}</Markdown>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 border-t border-border pt-4">
        <div className="relative rounded-lg border border-border bg-[hsl(var(--card-solid))] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
          <textarea
            ref={taRef}
            value={body}
            onChange={e => { setBody(e.target.value); syncCaret(e.target); setDismissed(false); setActiveIndex(0); }}
            onSelect={e => syncCaret(e.currentTarget)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            rows={3}
            placeholder="Write a comment…  (@ to mention · paste task links · ⌘/Ctrl + Enter to send)"
            className="w-full resize-none bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />

          {menuOpen && (
            <ul className="absolute left-2 right-2 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-lg border border-border bg-[hsl(var(--card-solid))] py-1 shadow-lg">
              {matches.map((m, idx) => (
                <li key={m.id}>
                  <button
                    type="button"
                    // mousedown (not click) so the textarea keeps focus/caret through the pick.
                    onMouseDown={e => { e.preventDefault(); selectMention(m); }}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={cnMenu(idx === active)}
                  >
                    <UserAvatar name={m.name} userId={m.id} size="xs" />
                    <span className="truncate">{m.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-border px-2 py-2">
            {error ? <span className="text-xs text-rose-500">{error}</span> : <span />}
            <button
              type="button"
              onClick={post}
              disabled={!body.trim() || posting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40"
            >
              <CornerDownLeft size={13} /> {posting ? "Posting…" : "Comment"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Row styling for a mention menu item (highlighted when active). */
function cnMenu(isActive: boolean): string {
  return [
    "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-foreground",
    isActive ? "bg-muted/70" : "hover:bg-muted/40",
  ].join(" ");
}
