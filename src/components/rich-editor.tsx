"use client";

import { useEffect, useRef, useState } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { Markdown } from "tiptap-markdown";
import {
  Bold, Italic, Strikethrough, Heading2, List, ListOrdered,
  CheckSquare, Code, Quote, Link2, Undo2, Redo2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PromptDialog } from "@/components/app-dialogs";
import { TASK_URL_RE, replaceTaskUrlsWithKeys } from "@/lib/task-ref-utils";
import { resolveTaskKeys } from "@/components/task-detail/sync-links";

/** tiptap-markdown attaches a `markdown` storage bucket it doesn't type. */
function getMarkdown(ed: Editor): string {
  const store = ed.storage as { markdown?: { getMarkdown: () => string } };
  return store.markdown?.getMarkdown() ?? "";
}

/**
 * WYSIWYG editor (Tiptap/ProseMirror — the engine Linear uses). Formatting
 * renders live as you type (bold shows bold, not `**bold**`); pasted rich text
 * and Markdown convert to real formatting. Value in/out is Markdown, so storage
 * and the read-only <Markdown> renderer are unchanged.
 *
 * NOTE: StarterKit v3 already bundles Link/Underline — configure link THROUGH
 * StarterKit; adding a separate Link extension throws "duplicate extension" and
 * silently kills the editor.
 */
export function RichEditor({ value, onChange, placeholder, minHeight = 160, bare = false, onFocusChange, autoFocus }: {
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  minHeight?: number;
  /**
   * Chromeless variant for composer dialogs: no border/background, and the
   * toolbar sits below the text and only appears while focused, so it never
   * shifts the text you're typing.
   */
  bare?: boolean;
  /** Fires when the editor gains or loses focus. */
  onFocusChange?: (focused: boolean) => void;
  /** Focus the editor once mounted. */
  autoFocus?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  // Tracks the last markdown we emitted, so external value changes reset the
  // editor but our own keystrokes never trigger a content reset (cursor jump).
  const lastEmitted = useRef(value);
  const editorRef = useRef<Editor | null>(null);

  const editor = useEditor({
    immediatelyRender: false, // avoid SSR hydration mismatch
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: placeholder ?? "Write something…" }),
      Markdown.configure({ html: false, transformPastedText: true, linkify: true }),
    ],
    content: value,
    editorProps: {
      attributes: { class: "prose-editor focus:outline-none", style: `min-height:${minHeight}px` },
      handlePaste: (_view, event) => {
        const pasted = event.clipboardData?.getData("text/plain");
        if (!pasted || !TASK_URL_RE.test(pasted)) return false;
        TASK_URL_RE.lastIndex = 0;
        event.preventDefault();
        void (async () => {
          const ids: string[] = [];
          for (const m of pasted.matchAll(TASK_URL_RE)) ids.push(m[1]!);
          const idToKey = await resolveTaskKeys(ids);
          const normalized = replaceTaskUrlsWithKeys(pasted, idToKey);
          editorRef.current?.commands.insertContent(normalized);
        })();
        return true;
      },
    },
    onFocus: () => {
      setFocused(true);
      onFocusChange?.(true);
    },
    onBlur: () => {
      setFocused(false);
      onFocusChange?.(false);
    },
    onUpdate: ({ editor }) => {
      const md = getMarkdown(editor);
      lastEmitted.current = md;
      onChange(md);
    },
  });

  editorRef.current = editor ?? null;

  useEffect(() => {
    if (autoFocus && editor) editor.commands.focus("end");
  }, [autoFocus, editor]);

  // Only reset content when the value changes from OUTSIDE (e.g. dialog opened on
  // a different record, or form reset) — never on our own emitted updates.
  useEffect(() => {
    if (!editor) return;
    if (value !== lastEmitted.current) {
      lastEmitted.current = value;
      editor.commands.setContent(value, { emitUpdate: false });
    }
  }, [value, editor]);

  if (!editor) {
    return (
      <div
        className={bare ? "" : "rounded-lg border border-border bg-card/60"}
        style={{ minHeight: bare ? minHeight : minHeight + 40 }}
      />
    );
  }

  const content = (
    <div
      className={cn("max-h-[50vh] cursor-text overflow-y-auto", bare ? "px-0 py-1" : "px-3 py-2")}
      // Clicking the empty padding focuses the editor at the end.
      onMouseDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); editor.chain().focus("end").run(); } }}
    >
      <EditorContent editor={editor} />
    </div>
  );

  if (bare) {
    return (
      <div>
        {content}
        {focused && <Toolbar editor={editor} bare />}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-[hsl(var(--card-solid))] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
      <Toolbar editor={editor} />
      {content}
    </div>
  );
}

function Toolbar({ editor, bare }: { editor: Editor; bare?: boolean }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");

  const btn = (active: boolean) =>
    cn("flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground",
      active && "bg-muted text-foreground");

  function openLinkDialog() {
    const prev = editor.getAttributes("link").href as string | undefined;
    setLinkUrl(prev ?? "https://");
    setLinkOpen(true);
  }

  function applyLink() {
    const url = linkUrl.trim();
    if (!url) {
      editor.chain().focus().unsetLink().run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
    }
    setLinkOpen(false);
  }

  const items: { icon: React.ReactNode; title: string; run: () => void; active?: boolean }[] = [
    { icon: <Heading2 size={14} />, title: "Heading", run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(), active: editor.isActive("heading", { level: 2 }) },
    { icon: <Bold size={14} />, title: "Bold (Ctrl+B)", run: () => editor.chain().focus().toggleBold().run(), active: editor.isActive("bold") },
    { icon: <Italic size={14} />, title: "Italic (Ctrl+I)", run: () => editor.chain().focus().toggleItalic().run(), active: editor.isActive("italic") },
    { icon: <Strikethrough size={14} />, title: "Strikethrough", run: () => editor.chain().focus().toggleStrike().run(), active: editor.isActive("strike") },
    { icon: <List size={14} />, title: "Bulleted list", run: () => editor.chain().focus().toggleBulletList().run(), active: editor.isActive("bulletList") },
    { icon: <ListOrdered size={14} />, title: "Numbered list", run: () => editor.chain().focus().toggleOrderedList().run(), active: editor.isActive("orderedList") },
    { icon: <CheckSquare size={14} />, title: "Checklist", run: () => editor.chain().focus().toggleTaskList().run(), active: editor.isActive("taskList") },
    { icon: <Quote size={14} />, title: "Quote", run: () => editor.chain().focus().toggleBlockquote().run(), active: editor.isActive("blockquote") },
    { icon: <Code size={14} />, title: "Code", run: () => editor.chain().focus().toggleCode().run(), active: editor.isActive("code") },
    { icon: <Link2 size={14} />, title: "Link (Ctrl+K)", run: openLinkDialog, active: editor.isActive("link") },
  ];

  return (
    <>
    <div className={cn(
      "flex flex-wrap items-center gap-0.5 px-1.5 py-1",
      bare ? "-mx-1.5 rounded-md bg-muted/40" : "border-b border-border bg-muted/30",
    )}>
      {items.map((t, i) => (
        <button key={i} type="button" title={t.title} aria-label={t.title}
          onMouseDown={e => e.preventDefault()} onClick={t.run} className={btn(!!t.active)}>
          {t.icon}
        </button>
      ))}
      <span className="mx-1 h-4 w-px bg-border" />
      <button type="button" title="Undo" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().undo().run()} className={btn(false)}><Undo2 size={14} /></button>
      <button type="button" title="Redo" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().redo().run()} className={btn(false)}><Redo2 size={14} /></button>
    </div>
    <PromptDialog
      open={linkOpen}
      onClose={() => setLinkOpen(false)}
      title="Insert link"
      description="Leave empty to remove the link from selected text."
      label="URL"
      value={linkUrl}
      onChange={setLinkUrl}
      placeholder="https://"
      submitLabel="Apply"
      onSubmit={applyLink}
      allowEmpty
    />
    </>
  );
}
