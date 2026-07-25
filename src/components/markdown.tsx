"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { TaskRefChip } from "./task-ref-chip";
import { parseTaskIdFromHref } from "@/lib/task-ref-utils";

// Task references inside prose: keys (ENG-142) and pasted task URLs.
const KEY_RE = /\b([A-Z][A-Z0-9]{1,9})-(\d+)\b/g;
const URL_RE = /https?:\/\/[^\s)]+\/teams\/[^/\s]+\/tasks\/([0-9a-f-]{36})/gi;
// Don't rewrite inside links or code — those are intentional literals.
const SKIP_TAGS = new Set(["a", "code", "pre"]);

type HastNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HastNode[] };

/** Splits a text value into text + `taskref` element nodes, or null if no refs. */
function splitText(value: string): HastNode[] | null {
  const marks: { start: number; end: number; node: HastNode }[] = [];
  for (const m of value.matchAll(URL_RE)) marks.push({ start: m.index!, end: m.index! + m[0].length, node: { type: "element", tagName: "taskref", properties: { dataId: m[1] }, children: [] } });
  for (const m of value.matchAll(KEY_RE)) {
    const start = m.index!, end = start + m[0].length;
    if (marks.some(x => start < x.end && end > x.start)) continue;
    marks.push({ start, end, node: { type: "element", tagName: "taskref", properties: { dataKey: m[0] }, children: [] } });
  }
  if (!marks.length) return null;
  marks.sort((a, b) => a.start - b.start);
  const out: HastNode[] = [];
  let pos = 0;
  for (const mk of marks) {
    if (mk.start > pos) out.push({ type: "text", value: value.slice(pos, mk.start) });
    out.push(mk.node);
    pos = mk.end;
  }
  if (pos < value.length) out.push({ type: "text", value: value.slice(pos) });
  return out;
}

/** rehype plugin: replace task keys/URLs in text with `taskref` elements. */
function rehypeTaskRefs() {
  const transform = (node: HastNode) => {
    if (!node.children) return;
    if (node.type === "element" && node.tagName && SKIP_TAGS.has(node.tagName)) return;
    const next: HastNode[] = [];
    for (const child of node.children) {
      if (child.type === "text" && child.value) {
        const split = splitText(child.value);
        if (split) { next.push(...split); continue; }
      } else if (child.children) {
        transform(child);
      }
      next.push(child);
    }
    node.children = next;
  };
  return (tree: HastNode) => transform(tree);
}

/**
 * Renders GitHub-flavored Markdown with app-themed styling. Raw HTML in the
 * source is NOT rendered (react-markdown escapes it by default), so this is safe
 * for user-authored content. Task keys (ENG-142) and pasted task URLs are turned
 * into interactive reference chips unless `withRefs` is false.
 */
export function Markdown({ children, className, withRefs = true }: { children: string; className?: string; withRefs?: boolean }) {
  return (
    <div className={cn("text-sm leading-relaxed text-foreground", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={withRefs ? [rehypeTaskRefs] : []}
        components={{
          // Custom node injected by rehypeTaskRefs.
          // @ts-expect-error — taskref is a custom element name, not in JSX.IntrinsicElements
          taskref: ({ node }: { node?: HastNode }) => (
            <TaskRefChip taskKey={node?.properties?.dataKey as string | undefined} taskId={node?.properties?.dataId as string | undefined} />
          ),
          h1: ({ children }) => <h1 className="mb-3 mt-5 text-lg font-semibold first:mt-0">{children}</h1>,
          h2: ({ children }) => <h2 className="mb-2 mt-5 text-base font-semibold first:mt-0">{children}</h2>,
          h3: ({ children }) => <h3 className="mb-2 mt-4 text-sm font-semibold first:mt-0">{children}</h3>,
          p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
          a: ({ href, children }) => {
            // @mentions are authored as markdown links [Name](user:<uuid>).
            if (typeof href === "string" && href.startsWith("user:")) {
              return <span className="rounded bg-[hsl(var(--amber)/0.15)] px-1 font-medium text-[hsl(var(--amber))]">@{children}</span>;
            }
            // GFM autolinks task URLs before rehypeTaskRefs runs — render as badges here.
            if (typeof href === "string") {
              const taskId = parseTaskIdFromHref(href);
              if (taskId) {
                const keyText = typeof children === "string" ? children : undefined;
                const keyMatch = keyText?.match(/^[A-Z][A-Z0-9]{1,9}-\d+$/);
                return <TaskRefChip taskId={taskId} taskKey={keyMatch?.[0]} />;
              }
            }
            return <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent underline hover:no-underline">{children}</a>;
          },
          ul: ({ children }) => <ul className="mb-3 ml-5 list-disc space-y-1 last:mb-0">{children}</ul>,
          ol: ({ children }) => <ol className="mb-3 ml-5 list-decimal space-y-1 last:mb-0">{children}</ol>,
          li: ({ children }) => <li className="pl-1">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="mb-3 border-l-2 border-border pl-4 italic text-muted-foreground">{children}</blockquote>
          ),
          code: ({ className: c, children }) => {
            const inline = !String(c ?? "").includes("language-");
            return inline
              ? <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{children}</code>
              : <code className={cn("font-mono text-[0.85em]", c)}>{children}</code>;
          },
          pre: ({ children }) => (
            <pre className="mb-3 overflow-x-auto rounded-lg border border-border bg-muted/50 p-3 last:mb-0">{children}</pre>
          ),
          hr: () => <hr className="my-4 border-border" />,
          img: ({ src, alt }) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt={alt ?? ""}
              className="my-3 max-h-[480px] w-auto max-w-full rounded-lg border border-border object-contain"
            />
          ),
          table: ({ children }) => (
            <div className="mb-3 overflow-x-auto last:mb-0">
              <table className="w-full border-collapse text-sm">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="border border-border bg-muted/50 px-3 py-1.5 text-left font-semibold">{children}</th>,
          td: ({ children }) => <td className="border border-border px-3 py-1.5">{children}</td>,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          input: ({ checked, type }) =>
            type === "checkbox"
              ? <input type="checkbox" checked={!!checked} readOnly className="mr-1.5 translate-y-[1px] accent-[var(--accent)]" />
              : null,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
