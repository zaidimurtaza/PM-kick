"use client";

import { useRef } from "react";
import { createAsciiRenderer, createDitherRenderer, beat, useCanvasLoop, type Shader } from "./engine";
import s from "./home.module.css";

type Renderer = { resize(w: number, h: number): void; draw(shade: Shader, t: number): void };

/** A shader rasterised as 1-bit Bayer dither. `cell` is CSS pixels per dither pixel. */
export function Dither({ shade, cell = 3, ink = 236, className = "", fps = 30 }: {
  shade: Shader;
  cell?: number;
  ink?: number;
  className?: string;
  fps?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const r = useRef<Renderer | null>(null);
  useCanvasLoop(
    ref,
    (w, h) => {
      if (!r.current && ref.current) r.current = createDitherRenderer(ref.current, cell, ink);
      r.current?.resize(w, h);
    },
    t => r.current?.draw(shade, t),
    fps,
  );
  return <canvas ref={ref} className={`${s.dither} ${className}`} aria-hidden="true" />;
}

/** A shader drawn in monospace characters. */
export function Ascii({ shade, className = "", fps = 24 }: { shade: Shader; className?: string; fps?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const r = useRef<Renderer | null>(null);
  useCanvasLoop(
    ref,
    (w, h) => {
      if (!r.current && ref.current) {
        r.current = createAsciiRenderer(ref.current, getComputedStyle(ref.current).fontFamily);
      }
      r.current?.resize(w, h);
    },
    t => r.current?.draw(shade, t),
    fps,
  );
  return <canvas ref={ref} className={`${s.ascii} ${className}`} aria-hidden="true" />;
}

/* ── Text field ──────────────────────────────────────────────────── */

const WORDS = (
  "sprint-14 PAY-212 backlog standup retro review blocked done shipped triage ENG-88 roadmap " +
  "capacity velocity burndown epic story bug spike planning OPS-31 design QA handoff release " +
  "milestone budget forecast rates invoice portfolio health on-track at-risk owner assignee " +
  "due:fri estimate 3pts 5pts 8pts WEB-407 calendar digest mention @pm @eng @admin viewer " +
  "agent plan move file chart summarize priority:high priority:low label:api label:infra " +
  "MOB-19 hotfix migration rollout checklist acceptance criteria sprint-15 DATA-73 onboarding"
).split(" ");

/**
 * Full-bleed wall of tiny words. Brightness per word comes from two drifting
 * wave fields, a heartbeat ripple from the centre, and a lens under the
 * cursor; a soft elliptical mask keeps the headline area quiet.
 */
export function TextField() {
  const ref = useRef<HTMLCanvasElement>(null);
  const st = useRef({
    ctx: null as CanvasRenderingContext2D | null,
    w: 0,
    h: 0,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    text: [] as string[],
    mx: -9999,
    my: -9999,
    bound: false,
  });

  useCanvasLoop(
    ref,
    (w, h) => {
      const canvas = ref.current;
      if (!canvas) return;
      const S = st.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `10.5px ${getComputedStyle(canvas).fontFamily}`;
      ctx.textBaseline = "middle";
      S.ctx = ctx;
      S.w = w;
      S.h = h;

      // Lay words out in rows, deterministic so every resize looks the same.
      const xs: number[] = [];
      const ys: number[] = [];
      const text: string[] = [];
      const lh = 15;
      let k = 7;
      for (let y = lh / 2; y < h; y += lh) {
        let x = -((y * 13) % 40);
        while (x < w) {
          k = (k * 31 + 17) % 9973;
          const word = WORDS[k % WORDS.length]!;
          const ww = ctx.measureText(word).width;
          xs.push(x + ww / 2);
          ys.push(y);
          text.push(word);
          x += ww + 7;
        }
      }
      S.xs = Float32Array.from(xs);
      S.ys = Float32Array.from(ys);
      S.text = text;

      if (!S.bound) {
        S.bound = true;
        const host = canvas.parentElement ?? canvas;
        host.addEventListener("pointermove", e => {
          const r = canvas.getBoundingClientRect();
          S.mx = e.clientX - r.left;
          S.my = e.clientY - r.top;
        }, { passive: true });
        host.addEventListener("pointerleave", () => { S.mx = S.my = -9999; });
      }
    },
    t => {
      const S = st.current;
      const ctx = S.ctx;
      if (!ctx) return;
      const { w, h, xs, ys, text, mx, my } = S;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h * 0.46;
      const maxR = Math.hypot(w, h) * 0.6;
      // Two expanding rings per heartbeat period (lub-dub).
      const period = 1.6;
      const p1 = (t % period) / period;
      const p2 = ((t - 0.28) % period + period) % period / period;
      const r1 = p1 * maxR;
      const r2 = p2 * maxR;
      const pulse = beat(t);

      const LEVELS = 10;
      const buckets: number[][] = Array.from({ length: LEVELS }, () => []);
      for (let i = 0; i < xs.length; i++) {
        const x = xs[i]!;
        const y = ys[i]!;
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        let a = 0.05;
        // Drifting interference bands.
        const wv = Math.sin(x * 0.0055 + y * 0.0032 - t * 0.7) * Math.sin(y * 0.009 - x * 0.002 + t * 0.45);
        a += wv > 0.35 ? (wv - 0.35) * 0.55 : 0;
        // Heartbeat ripples.
        a += 0.75 * Math.exp(-(((d - r1) / 46) ** 2)) * (1 - p1);
        a += 0.45 * Math.exp(-(((d - r2) / 38) ** 2)) * (1 - p2);
        // Cursor lens.
        const ld = (x - mx) ** 2 + (y - my) ** 2;
        a += 0.85 * Math.exp(-ld / 16000);
        // Quiet zone behind the headline.
        const e = (dx / (w * 0.34)) ** 2 + (dy / (h * 0.34)) ** 2;
        a *= Math.min(1, Math.max(0.02, (e - 0.35) * 0.9)) * (0.92 + 0.08 * pulse);
        const level = Math.min(LEVELS - 1, Math.floor(a * LEVELS));
        if (level > 0 || a > 0.05) buckets[level]!.push(i);
      }
      ctx.textAlign = "center";
      for (let l = 0; l < LEVELS; l++) {
        const list = buckets[l]!;
        if (!list.length) continue;
        ctx.fillStyle = `rgba(255,255,255,${(0.06 + (l / (LEVELS - 1)) * 0.94).toFixed(3)})`;
        for (const i of list) ctx.fillText(text[i]!, xs[i]!, ys[i]!);
      }
    },
    30,
  );

  return <canvas ref={ref} className={s.textField} aria-hidden="true" />;
}
