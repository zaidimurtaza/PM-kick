"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button, Input, Label } from "@/components/ui";

export type ConfirmOptions = {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "default";
};

type ConfirmDialogProps = ConfirmOptions & {
  open: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Production confirm modal — replaces window.confirm for destructive actions.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "default",
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !loading) onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto">
      <div className="fixed inset-0 bg-black/45 backdrop-blur-[1px]" onClick={loading ? undefined : onCancel} />
      <div className="pointer-events-none relative flex min-h-full items-center justify-center p-4">
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          aria-describedby="confirm-dialog-desc"
          className="pointer-events-auto w-full max-w-md rounded-xl border border-border bg-[hsl(var(--card-solid))] shadow-xl"
        >
          <div className="flex items-start gap-3 px-5 pt-5">
            {variant === "danger" && (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertTriangle size={18} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <h2 id="confirm-dialog-title" className="text-base font-semibold text-foreground">{title}</h2>
              <p id="confirm-dialog-desc" className="mt-1.5 text-sm leading-relaxed text-muted-foreground whitespace-pre-line">{description}</p>
            </div>
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>
          <div className="flex justify-end gap-2 px-5 py-4">
            <Button variant="secondary" size="sm" onClick={onCancel} disabled={loading}>{cancelLabel}</Button>
            <Button
              variant={variant === "danger" ? "danger" : "primary"}
              size="sm"
              onClick={onConfirm}
              disabled={loading}
            >
              {loading ? "Working…" : confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Promise-based confirm hook — mount ConfirmDialog from the returned component.
 */
export function useConfirm() {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const resolveRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    setOptions(opts);
    setOpen(true);
    setLoading(false);
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
    });
  }, []);

  const finish = useCallback((result: boolean) => {
    setOpen(false);
    setLoading(false);
    resolveRef.current?.(result);
    resolveRef.current = null;
  }, []);

  const ConfirmDialogHost = useCallback(() => {
    if (!options) return null;
    return (
      <ConfirmDialog
        open={open}
        {...options}
        loading={loading}
        onCancel={() => finish(false)}
        onConfirm={() => finish(true)}
      />
    );
  }, [open, options, loading, finish]);

  return { confirm, setConfirmLoading: setLoading, ConfirmDialog: ConfirmDialogHost };
}

type PromptDialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  submitLabel: string;
  onSubmit: () => void;
  submitting?: boolean;
  allowEmpty?: boolean;
};

/**
 * Simple input modal — replaces window.prompt for short text entry.
 */
export function PromptDialog({
  open,
  onClose,
  title,
  description,
  label,
  value,
  onChange,
  placeholder,
  submitLabel,
  onSubmit,
  submitting,
  allowEmpty = false,
}: PromptDialogProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto">
      <div className="fixed inset-0 bg-black/45 backdrop-blur-[1px]" onClick={submitting ? undefined : onClose} />
      <div className="pointer-events-none relative flex min-h-full items-start justify-center p-4 sm:pt-[18vh]">
        <div className="pointer-events-auto w-full max-w-md rounded-xl border border-border bg-[hsl(var(--card-solid))] shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">{title}</h2>
              {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
            </div>
            <button type="button" onClick={onClose} disabled={submitting} className="rounded-md p-1 text-muted-foreground hover:bg-muted">
              <X size={16} />
            </button>
          </div>
          <form
            className="space-y-4 px-5 py-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!submitting && (allowEmpty || value.trim())) onSubmit();
            }}
          >
            <div>
              <Label>{label}</Label>
              <Input
                value={value}
                onChange={onChange}
                placeholder={placeholder}
                autoFocus
                disabled={submitting}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
              <Button type="submit" size="sm" disabled={submitting || (!allowEmpty && !value.trim())}>
                {submitting ? "Saving…" : submitLabel}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
