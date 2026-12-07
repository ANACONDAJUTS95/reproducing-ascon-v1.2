"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CANVAS_H, CANVAS_W } from "../ui";

/**
 * Lays out its child at 1920x1080 and scales it to fit the available box,
 * keeping 16:9 (letterboxed). Slides therefore look the same at 1280x720,
 * 1920x1080 or on a projector, and never need scrolling. The stage stays
 * hidden until the bundled fonts are loaded (at most 1.5 s), so the first
 * frame already has the final type: no flash of fallback text, no layout jump.
 */
export function Stage({ children, label }: { children: ReactNode; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 0, left: 0, top: 0 });
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    let done = false;
    const ready = () => {
      if (!done) {
        done = true;
        setFontsReady(true);
      }
    };
    void document.fonts.ready.then(ready);
    const id = window.setTimeout(ready, 1500);
    return () => window.clearTimeout(id);
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) {
      return;
    }
    const update = () => {
      const { width, height } = el.getBoundingClientRect();
      const scale = Math.min(width / CANVAS_W, height / CANVAS_H);
      setFit({ scale, left: (width - CANVAS_W * scale) / 2, top: (height - CANVAS_H * scale) / 2 });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={box} className="relative h-full w-full overflow-hidden">
      <section
        aria-label={label}
        aria-roledescription="slide"
        className="absolute origin-top-left"
        style={{
          width: CANVAS_W,
          height: CANVAS_H,
          left: fit.left,
          top: fit.top,
          transform: `scale(${fit.scale})`,
          visibility: fit.scale === 0 || !fontsReady ? "hidden" : "visible",
        }}
      >
        {children}
      </section>
    </div>
  );
}
