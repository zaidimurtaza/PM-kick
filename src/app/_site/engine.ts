"use client";

import { useEffect, type RefObject } from "react";

/**
 * Rendering core for the homepage visuals: an animation loop that only runs
 * while its canvas is on screen, a Bayer-dither rasteriser, an ASCII
 * rasteriser, and the shading functions they draw.
 *
 * A shader maps a normalised point (u, v in 0..1), time t (seconds) and the
 * canvas aspect ratio (w / h) to a brightness in 0..1.
 */
export type Shader = (u: number, v: number, t: number, aspect: number) => number;

/** Classic 8×8 ordered-dither matrix, normalised to thresholds in (0, 1). */
const BAYER_8 = (() => {
  const m = [
    0, 32, 8, 40, 2, 34, 10, 42,
    48, 16, 56, 24, 50, 18, 58, 26,
    12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41,
    51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37,
    63, 31, 55, 23, 61, 29, 53, 21,
  ];
  return Float32Array.from(m, n => (n + 0.5) / 64);
})();

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Drives `frame(t)` with requestAnimationFrame at up to `fps`, but only while
 * the canvas is visible and the tab is in the foreground. `resize(w, h)` runs
 * on mount and whenever the canvas box changes (CSS pixels). Under reduced
 * motion it draws a single still frame.
 */
export function useCanvasLoop(
  ref: RefObject<HTMLCanvasElement | null>,
  resize: (w: number, h: number) => void,
  frame: (t: number) => void,
  fps = 30,
) {
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const still = reducedMotion();
    let raf = 0;
    let visible = false;
    let last = 0;
    const start = performance.now();
    const interval = 1000 / fps;

    const tick = (now: number) => {
      raf = 0;
      if (!visible || document.hidden) return;
      if (now - last >= interval) {
        last = now;
        frame((now - start) / 1000);
      }
      raf = requestAnimationFrame(tick);
    };
    const run = () => {
      if (still) frame(2.2);
      else if (!raf) raf = requestAnimationFrame(tick);
    };

    const ro = new ResizeObserver(() => {
      const { width, height } = canvas.getBoundingClientRect();
      if (width && height) {
        resize(width, height);
        frame(still ? 2.2 : (performance.now() - start) / 1000);
      }
    });
    ro.observe(canvas);

    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) run();
    });
    io.observe(canvas);

    const onVis = () => { if (!document.hidden && visible) run(); };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      cancelAnimationFrame(raf);
    };
    // The callbacks close over refs only; re-subscribing on every render would
    // restart the clock, so the loop is wired once per canvas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, fps]);
}

/**
 * Rasterises a shader as 1-bit ordered dither. The canvas backing store is the
 * dither grid itself (one canvas pixel per `cell` CSS pixels) and CSS scales
 * it up with `image-rendering: pixelated`, so each frame is a single
 * putImageData with no scaling cost.
 */
export function createDitherRenderer(canvas: HTMLCanvasElement, cell: number, ink: number) {
  const ctx = canvas.getContext("2d");
  let img: ImageData | null = null;
  let gw = 0;
  let gh = 0;
  return {
    resize(w: number, h: number) {
      gw = Math.max(1, Math.ceil(w / cell));
      gh = Math.max(1, Math.ceil(h / cell));
      canvas.width = gw;
      canvas.height = gh;
      img = ctx?.createImageData(gw, gh) ?? null;
    },
    draw(shade: Shader, t: number) {
      if (!ctx || !img) return;
      const d = img.data;
      const aspect = gw / gh;
      for (let y = 0; y < gh; y++) {
        const v = y / gh;
        const row = (y & 7) * 8;
        for (let x = 0; x < gw; x++) {
          const on = shade(x / gw, v, t, aspect) > BAYER_8[row + (x & 7)];
          const i = (y * gw + x) * 4;
          d[i] = d[i + 1] = d[i + 2] = ink;
          d[i + 3] = on ? 255 : 0;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
  };
}

const RAMP = " .,:;-=+*#%@";

/** Rasterises a shader into monospace characters picked by brightness. */
export function createAsciiRenderer(canvas: HTMLCanvasElement, font: string, cw = 8, ch = 13) {
  const ctx = canvas.getContext("2d");
  let cols = 0;
  let rows = 0;
  let w = 0;
  let h = 0;
  return {
    resize(cssW: number, cssH: number) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = cssW;
      h = cssH;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.floor(cssW / cw);
      rows = Math.floor(cssH / ch);
    },
    draw(shade: Shader, t: number) {
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      ctx.font = `11px ${font}`;
      ctx.textBaseline = "top";
      const aspect = (cols * cw) / (rows * ch);
      // Bucket by brightness so fillStyle changes a handful of times per frame.
      const buckets: string[][] = [[], [], [], []];
      const pos: number[][][] = [[], [], [], []];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const s = Math.min(0.999, Math.max(0, shade(c / cols, r / rows, t, aspect)));
          const idx = Math.floor(s * RAMP.length);
          if (idx === 0) continue;
          const b = Math.min(3, Math.floor(s * 4));
          buckets[b]!.push(RAMP[idx]!);
          pos[b]!.push([c * cw, r * ch]);
        }
      }
      const tones = ["#3a3a3a", "#6b6b6b", "#a8a8a8", "#f2f2f2"];
      for (let b = 0; b < 4; b++) {
        ctx.fillStyle = tones[b]!;
        const chars = buckets[b]!;
        const p = pos[b]!;
        for (let i = 0; i < chars.length; i++) ctx.fillText(chars[i]!, p[i]![0]!, p[i]![1]!);
      }
    },
  };
}

/* ── Shaders ─────────────────────────────────────────────────────── */

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
const smooth = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

/** Heartbeat envelope: two quick beats (lub-dub), then rest. Period ~1.6s. */
export function beat(t: number) {
  const p = (t % 1.6) / 1.6;
  return Math.exp(-((p - 0.05) ** 2) / 0.0012) + 0.6 * Math.exp(-((p - 0.2) ** 2) / 0.0015);
}

/** A lit globe with turning meridians and parallels. */
export const globe: Shader = (u, v, t, a) => {
  const x = (u - 0.5) * a * 2.3;
  const y = (v - 0.5) * 2.3;
  const r2 = x * x + y * y;
  if (r2 > 1) {
    // Faint halo just outside the rim.
    const d = Math.sqrt(r2) - 1;
    return d < 0.08 ? 0.18 * (1 - d / 0.08) : 0;
  }
  const z = Math.sqrt(1 - r2);
  const lx = Math.cos(t * 0.35) * 0.7;
  const ly = -0.45;
  const lz = 0.55;
  const lam = Math.max(0, (x * lx + y * ly + z * lz) / 1.0);
  const lon = Math.atan2(x, z) + t * 0.4;
  const lat = Math.asin(y);
  const grid = Math.abs(Math.sin(lon * 6)) < 0.07 || Math.abs(Math.sin(lat * 7)) < 0.06 ? 0.35 : 0;
  return clamp01(lam * 0.92 + grid + 0.04);
};

/** Rolling dither ocean under a horizon. */
export const terrain: Shader = (u, v, t) => {
  const horizon = 0.28;
  if (v < horizon) return 0;
  const depth = 1 / (v - horizon + 0.035);
  const x = (u - 0.5) * depth;
  const wave = Math.sin(x * 1.4 + Math.sin(depth * 0.5 - t) * 1.5) * 0.5 + Math.sin(depth * 1.6 - t * 1.8);
  // Sharpen into crests so the sea reads as lines, not a flat 50% screen.
  const crest = Math.pow(clamp01(0.5 + 0.34 * wave), 3.2);
  const fade = smooth(horizon, 1, v);
  return clamp01(crest * fade * 1.5 + smooth(horizon, horizon + 0.012, v) * (1 - smooth(horizon + 0.012, horizon + 0.03, v)) * 0.6);
};

/** Concentric rings radiating from centre, pumped by the heartbeat. */
export const pulseRings: Shader = (u, v, t, a) => {
  const d = Math.hypot((u - 0.5) * a, v - 0.5);
  const rings = 0.5 + 0.5 * Math.cos(d * 38 - t * 5);
  const b = beat(t);
  return clamp01(rings * Math.exp(-d * 2.6) * (0.55 + 0.45 * b) + Math.exp(-(d * d) / 0.004) * (0.4 + 0.6 * b));
};

/** Rising bar chart with dithered shading inside each bar. */
export const bars: Shader = (u, v, t) => {
  const n = 9;
  const i = Math.floor(u * n);
  const f = u * n - i;
  if (f < 0.18 || f > 0.82) return 0;
  const h = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.9 + i * 0.75)) * (0.55 + i / (n * 2));
  const y = 1 - v;
  if (y > h) return Math.abs(y - h - 0.015) < 0.006 ? 0.5 : 0;
  return clamp01(0.18 + 0.75 * (y / h));
};

/** Capacity heatmap: a grid of cells whose load drifts; overloaded cells pulse. */
export const heat: Shader = (u, v, t) => {
  const cols = 14;
  const rows = 6;
  const cx = Math.floor(u * cols);
  const cy = Math.floor(v * rows);
  const fx = u * cols - cx;
  const fy = v * rows - cy;
  if (fx < 0.12 || fy < 0.14) return 0;
  const seed = Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453;
  const n = seed - Math.floor(seed);
  const load = 0.5 + 0.5 * Math.sin(t * (0.4 + n) + n * 6.28);
  const over = n > 0.86 ? 0.35 * beat(t + n) : 0;
  return clamp01(load * 0.75 + over + 0.04);
};

/** Role orbits: rings with a node riding each one. */
export const orbits: Shader = (u, v, t, a) => {
  const x = (u - 0.5) * a;
  const y = v - 0.5;
  const d = Math.hypot(x, y);
  let s = 0;
  const radii = [0.11, 0.2, 0.29, 0.38];
  for (let i = 0; i < radii.length; i++) {
    const r = radii[i]!;
    s += 0.32 * Math.exp(-(((d - r) / 0.006) ** 2));
    const ang = t * (0.9 - i * 0.17) + i * 1.7;
    const nx = Math.cos(ang) * r;
    const ny = Math.sin(ang) * r;
    s += Math.exp(-((x - nx) ** 2 + (y - ny) ** 2) / 0.0009);
  }
  s += Math.exp(-(d * d) / 0.0018) * (0.6 + 0.4 * beat(t));
  return clamp01(s);
};

/** ECG trace scrolling left, with a soft glow under the line. */
export const ecg: Shader = (u, v, t) => {
  const p = (u * 1.4 + t * 0.35) % 1;
  let y = 0.55;
  if (p > 0.42 && p < 0.46) y -= (p - 0.42) * 6;
  else if (p >= 0.46 && p < 0.5) y = 0.31 + (p - 0.46) * 14;
  else if (p >= 0.5 && p < 0.54) y = 0.87 - (p - 0.5) * 8;
  else if (p > 0.66 && p < 0.76) y -= 0.07 * Math.sin(((p - 0.66) / 0.1) * Math.PI);
  const dy = v - y;
  return clamp01(Math.exp(-((dy / 0.018) ** 2)) + 0.22 * Math.exp(-((dy / 0.09) ** 2)));
};

/** A slowly breathing radial field — the CTA eclipse. */
export const eclipse: Shader = (u, v, t, a) => {
  const x = (u - 0.5) * a;
  const y = v - 1.32;
  const d = Math.hypot(x, y);
  const rim = 0.62 + 0.006 * beat(t);
  if (d < rim) return 0;
  const glow = 0.85 * Math.exp(-(d - rim) * 5.5);
  const rays = 0.82 + 0.18 * Math.sin(Math.atan2(y, x) * 40 + t * 0.6);
  // Keep the upper half (where the headline sits) clean.
  return clamp01(glow * rays * smooth(0.5, 0.78, v));
};
