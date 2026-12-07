"use client";

import { motion } from "framer-motion";
import { useEffect, useRef } from "react";
import { permute, ROTATIONS, stateFromHex, stateToHex, STATE_WORDS } from "@/lib/ascon";
import { site } from "@/lib/site";

export type Mood = "ace" | "feranz";

export interface BackgroundProps {
  readonly mood: Mood;
  /** Data-heavy slide: slower, fainter lanes. */
  readonly calm: boolean;
  /** False: draw one still frame and stop (reduced motion, M key, or a live measurement). */
  readonly running: boolean;
  /** Why it is not running, for the data-bg attribute the browser checks read. */
  readonly reason: "running" | "paused" | "static";
  readonly theme: "dark" | "light";
}

/** Text of each lane: word x_i of successive p^12 states, starting from the self-test input. */
function laneWords(count: number): string[][] {
  const lanes: string[][] = Array.from({ length: STATE_WORDS }, () => []);
  const state = stateFromHex([...site.selftest.input]);
  for (let n = 0; n < count; n++) {
    permute(state, 12);
    stateToHex(state).forEach((w, i) => lanes[i]?.push(w));
  }
  return lanes;
}

/** Drift speed of lane i in CSS px/s: proportional to that word's two rotation amounts. */
function laneSpeed(i: number): number {
  const [a, b] = ROTATIONS[i] ?? [10, 10];
  return (6 + (a + b) * 0.16) * (i % 2 === 0 ? 1 : -1);
}

const GLYPH_PX = 20;
const LANE_Y = [0.14, 0.32, 0.5, 0.68, 0.86];
const STRIP_CSS_WIDTH = 4200;

interface Strip {
  readonly canvas: HTMLCanvasElement;
  readonly width: number; // device px
}

function renderStrips(words: string[][], dpr: number, color: string): Strip[] {
  return words.map((lane, i) => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const font = `400 ${GLYPH_PX * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
    const label = `x${i}`;
    let text = "";
    let n = 0;
    if (ctx !== null) {
      ctx.font = font;
      while (ctx.measureText(text).width < STRIP_CSS_WIDTH * dpr) {
        text += `${label} ${lane[n % lane.length] ?? ""}      `;
        n++;
      }
    }
    const width = Math.ceil(ctx?.measureText(text).width ?? 1);
    canvas.width = width;
    canvas.height = Math.ceil(GLYPH_PX * dpr * 1.6);
    const c = canvas.getContext("2d");
    if (c !== null) {
      c.font = font;
      c.fillStyle = color;
      c.textBaseline = "middle";
      c.fillText(text, 0, canvas.height / 2);
    }
    return { canvas, width };
  });
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
}

declare global {
  interface Window {
    /** Frame statistics of the background, read by the browser checks. */
    __bgStats?: { frames: number; drawMs: number; reset: () => void };
  }
}

/**
 * Animated background, behind every slide:
 *  - five faint lanes of hex glyphs, one per 64-bit word of the 320-bit state,
 *    each showing that word over successive p^12 calls (computed with ../src)
 *    and drifting at a speed set by that word's rotation amounts;
 *  - two soft glows (framer-motion opacity crossfade) in the section colour:
 *    teal for Ace's part, blue for Feranz's part.
 * One small canvas draw per frame (10 drawImage calls); glow drift is a CSS
 * transform animation on the compositor. It stops completely when not running.
 */
export function Background({ mood, calm, running, reason, theme }: BackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const target = useRef({ speed: 1, alpha: 1 });
  target.current = { speed: calm ? 0.35 : mood === "ace" ? 1 : 0.8, alpha: calm ? 0.65 : 1 };
  const runningRef = useRef(running);
  runningRef.current = running;

  useEffect(() => {
    document.documentElement.dataset.bg = reason;
  }, [reason]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d") ?? null;
    if (canvas === null || ctx === null) {
      return;
    }
    let disposed = false;
    let raf = 0;
    let strips: Strip[] = [];
    const words = laneWords(24);
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const offsets = LANE_Y.map((_, i) => (i * 977) % 1600);
    let speed = target.current.speed;
    let alpha = target.current.alpha;
    let last = performance.now();
    const stats = { frames: 0, drawMs: 0, reset: () => ((stats.frames = 0), (stats.drawMs = 0), undefined) };
    window.__bgStats = stats;

    const resize = () => {
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
    };

    const draw = () => {
      const t0 = performance.now();
      // Strengths checked for AA on the worst pixel (reports/presentation.md).
      const glyphAlpha = (theme === "dark" ? 0.045 : 0.035) * alpha;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = glyphAlpha;
      strips.forEach((s, i) => {
        const y = Math.round(canvas.height * (LANE_Y[i] ?? 0.5) - s.canvas.height / 2);
        const off = (((offsets[i] ?? 0) * dpr) % s.width + s.width) % s.width;
        ctx.drawImage(s.canvas, -off, y);
        if (s.width - off < canvas.width) {
          ctx.drawImage(s.canvas, s.width - off, y);
        }
      });
      ctx.globalAlpha = 1;
      stats.drawMs += performance.now() - t0;
      stats.frames += 1;
    };

    const frame = (now: number) => {
      if (disposed) {
        return;
      }
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // Ease towards the slide's mood instead of jumping.
      speed += (target.current.speed - speed) * Math.min(1, dt * 1.5);
      alpha += (target.current.alpha - alpha) * Math.min(1, dt * 1.5);
      offsets.forEach((o, i) => (offsets[i] = o + laneSpeed(i) * speed * dt));
      draw();
      if (runningRef.current) {
        raf = requestAnimationFrame(frame);
      } else {
        raf = 0;
      }
    };

    const start = () => {
      if (raf === 0 && runningRef.current) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    const onResize = () => {
      resize();
      draw();
    };

    resize();
    // Glyphs use the bundled IBM Plex Mono: wait for it so the first frame is final.
    void document.fonts.ready.then(() => {
      if (disposed) {
        return;
      }
      strips = renderStrips(words, dpr, cssVar("--fg"));
      draw();
      start();
    });
    window.addEventListener("resize", onResize);
    const poll = window.setInterval(start, 250); // resume after a pause
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearInterval(poll);
      window.removeEventListener("resize", onResize);
    };
  }, [theme]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden bg-bg" data-bg-layer="">
      <motion.div
        className={`bg-glow bg-glow-a ${running ? "" : "bg-glow-still"}`}
        style={{ background: "radial-gradient(closest-side, var(--glow-a), transparent)" }}
        initial={false}
        animate={{ opacity: (mood === "ace" ? 1 : 0.15) * (calm ? 0.6 : 1) }}
        transition={{ duration: 1.2, ease: "easeOut" }}
      />
      <motion.div
        className={`bg-glow bg-glow-b ${running ? "" : "bg-glow-still"}`}
        style={{ background: "radial-gradient(closest-side, var(--glow-b), transparent)" }}
        initial={false}
        animate={{ opacity: (mood === "feranz" ? 1 : 0.2) * (calm ? 0.6 : 1) }}
        transition={{ duration: 1.2, ease: "easeOut" }}
      />
      <div className="bg-grid absolute inset-0" />
      <canvas ref={canvasRef} className="bg-lanes absolute inset-0 h-full w-full" />
    </div>
  );
}
