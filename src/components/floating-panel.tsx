"use client";

import { useEffect, useState, type RefObject, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface FloatingPosition {
  top: number;
  bottom: number;
  left: number;
  width: number;
  preferBelow: boolean;
  maxHeight: number;
}

/**
 * Tracks anchor position for portaled dropdowns (avoids overflow-hidden clipping).
 * @param {boolean} open - Whether the panel is visible
 * @param {RefObject<HTMLElement | null>} anchorRef - Trigger element
 * @param {object} [opts] - Placement options
 */
export function useFloatingPosition(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  opts?: { width?: number; align?: "left" | "right"; gap?: number },
): FloatingPosition {
  const [pos, setPos] = useState<FloatingPosition>({
    top: 0, bottom: 0, left: 0, width: 0, preferBelow: true, maxHeight: 400,
  });

  useEffect(() => {
    if (!open || !anchorRef.current) return;

    const update = () => {
      const rect = anchorRef.current!.getBoundingClientRect();
      const width = opts?.width ?? rect.width;
      const gap = opts?.gap ?? 8;
      let left = opts?.align === "right" ? rect.right - width : rect.left;
      left = Math.min(Math.max(8, left), window.innerWidth - width - 8);

      const spaceBelow = window.innerHeight - rect.bottom - gap - 8;
      const spaceAbove = rect.top - gap - 8;
      const preferBelow = spaceBelow >= spaceAbove;

      setPos({
        top: rect.bottom + gap,
        bottom: window.innerHeight - rect.top + gap,
        left,
        width,
        preferBelow,
        maxHeight: Math.max(120, preferBelow ? spaceBelow : spaceAbove),
      });
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, anchorRef, opts?.width, opts?.align, opts?.gap]);

  return pos;
}

/**
 * Renders children in a fixed-position portal anchored to a trigger.
 */
export function FloatingPortal({ open, anchorRef, children, width, align = "right", className, zIndex = 250, panelRef }: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  width?: number;
  align?: "left" | "right";
  className?: string;
  zIndex?: number;
  panelRef?: RefObject<HTMLDivElement | null>;
}) {
  const pos = useFloatingPosition(open, anchorRef, { width, align });

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={panelRef}
      className={className}
      style={{
        position: "fixed",
        ...(pos.preferBelow ? { top: pos.top } : { bottom: pos.bottom }),
        left: pos.left,
        width: width ?? pos.width,
        maxHeight: pos.maxHeight,
        zIndex,
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/**
 * Closes a floating panel when clicking outside both anchor and panel.
 */
export function useFloatingDismiss(
  open: boolean,
  onClose: () => void,
  anchorRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      const target = e.target as Node;
      if (anchorRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      onClose();
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open, onClose, anchorRef, panelRef]);
}

/**
 * Renders a modal in a portal so it is never clipped by app overflow containers.
 */
export function ModalPortal({ open, children }: { open: boolean; children: ReactNode }) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(children, document.body);
}
