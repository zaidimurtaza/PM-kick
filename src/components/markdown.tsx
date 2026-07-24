"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/**
 * Renders GitHub-flavored Markdown with app-themed styling. Raw HTML in the
 * source is NOT rendered (react-markdown escapes it by default), so this is safe
 * for user-authored content.
 */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("text-sm leading-relaxed text-foreground", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h1 className="mb-3 mt-5 text-lg font-semibold first:mt-0">{children}</h1>,
          h2: ({ children }) => <h2 className="mb-2 mt-5 text-base font-semibold first:mt-0">{children}</h2>,
          h3: ({ children }) => <h3 className="mb-2 mt-4 text-sm font-semibold first:mt-0">{children}</h3>,
          p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent underline hover:no-underline">{children}</a>
          ),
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
