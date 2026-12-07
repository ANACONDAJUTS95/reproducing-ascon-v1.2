"use client";

import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { SLIDES, TOTAL_TARGET, type SlideMeta } from "@/content/talk";
import { Stage } from "./Stage";
import { PresenterPanel } from "./PresenterPanel";
import { HelpOverlay } from "./HelpOverlay";

export interface SlideProps {
  readonly meta: SlideMeta;
  readonly number: number;
  readonly total: number;
  /** True while this slide is on screen. */
  readonly active: boolean;
}

type Theme = "dark" | "light";

const CHANNEL = "ascon-deck";
const THEME_KEY = "ascon-deck-theme";

function readHash(total: number): number | null {
  const m = /^#\/(\d+)$/.exec(window.location.hash);
  if (m === null) {
    return null;
  }
  const n = Number(m[1]);
  return n >= 1 && n <= total ? n - 1 : null;
}

/** True if a key press belongs to a form control rather than to the deck. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function isActivatable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.tagName === "BUTTON" || target.tagName === "A" || target.tagName === "SUMMARY");
}

export function Deck({ components }: { components: Readonly<Record<string, ComponentType<SlideProps>>> }) {
  const total = SLIDES.length;
  const [index, setIndex] = useState(0);
  const [presenter, setPresenter] = useState(false);
  const [help, setHelp] = useState(false);
  const [theme, setTheme] = useState<Theme>("dark");
  const [jump, setJump] = useState("");
  const [controlsVisible, setControlsVisible] = useState(true);
  const [now, setNow] = useState(0);
  const [running, setRunning] = useState(false);

  // Time spent per slide (ms) while the timer runs.
  const spent = useRef<number[]>(SLIDES.map(() => 0));
  const enteredAt = useRef(0);
  const shownIndex = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const remote = useRef(false);
  const hideTimer = useRef<number | undefined>(undefined);

  // --- initial state from URL hash and saved theme -------------------------
  useEffect(() => {
    const fromHash = readHash(total);
    if (fromHash !== null) {
      setIndex(fromHash);
    }
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") {
        setTheme(saved);
      }
    } catch {
      // storage unavailable: keep the default theme
    }
    const onHash = () => {
      const n = readHash(total);
      if (n !== null) {
        setIndex(n);
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [total]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // --- sync between windows (presenter window <-> audience window) ---------
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") {
      return;
    }
    const ch = new BroadcastChannel(CHANNEL);
    channel.current = ch;
    ch.onmessage = (event: MessageEvent<{ type: string; index: number }>) => {
      if (event.data.type === "goto" && Number.isInteger(event.data.index)) {
        remote.current = true;
        setIndex(Math.max(0, Math.min(total - 1, event.data.index)));
      }
    };
    return () => {
      ch.close();
      channel.current = null;
    };
  }, [total]);

  // --- on every slide change: hash, broadcast, timer bookkeeping -----------
  useEffect(() => {
    const t = Date.now();
    if (running) {
      spent.current[shownIndex.current] = (spent.current[shownIndex.current] ?? 0) + (t - enteredAt.current);
    }
    enteredAt.current = t;
    shownIndex.current = index;
    setNow(t);

    const hash = `#/${index + 1}`;
    if (window.location.hash !== hash) {
      window.history.replaceState(null, "", hash);
    }
    if (remote.current) {
      remote.current = false;
    } else {
      channel.current?.postMessage({ type: "goto", index });
    }
    document.title = `${index + 1}/${total} ${SLIDES[index]?.title ?? ""} | Reproducing Ascon v1.2`;
    // `running` is read but deliberately not a dependency: toggling the
    // timer must not count as a slide change.
  }, [index, total]);

  // Clock tick for the presenter timers.
  useEffect(() => {
    if (!running) {
      return;
    }
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [running]);

  // Overflow check of the visible slide (exposed for automated checks).
  useEffect(() => {
    const check = () => {
      const root = document.querySelector<HTMLElement>(`[data-slide-index="${index}"]`);
      const body = root?.querySelector<HTMLElement>("[data-slide-body]") ?? null;
      let over =
        body !== null && (body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1);
      if (!over && root !== null) {
        // Any element sticking out of the 16:9 canvas also counts.
        const box = root.getBoundingClientRect();
        over = Array.from(root.querySelectorAll("*")).some((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > box.right + 1 || r.bottom > box.bottom + 1 || r.left < box.left - 1);
        });
      }
      document.documentElement.dataset.overflow = over ? (SLIDES[index]?.id ?? "?") : "none";
    };
    // Re-checked periodically: widgets change their own content without a deck re-render.
    check();
    const id = window.setInterval(check, 300);
    return () => window.clearInterval(id);
  }, [index]);

  const go = useCallback(
    (i: number) => {
      const next = Math.max(0, Math.min(total - 1, i));
      if (!running && next > 0 && index === 0) {
        // Start the timer automatically when leaving the title slide.
        spent.current = SLIDES.map(() => 0);
        enteredAt.current = Date.now();
        setRunning(true);
      }
      setIndex(next);
    },
    [index, running, total],
  );

  const toggleTimer = useCallback(() => {
    spent.current = SLIDES.map(() => 0);
    enteredAt.current = Date.now();
    setNow(Date.now());
    setRunning((r) => !r);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement !== null) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }, []);

  // --- keyboard -------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) {
        return;
      }
      if (help && e.key !== "Escape" && e.key !== "?" && e.key !== "h") {
        return;
      }
      const key = e.key;
      if (/^\d$/.test(key)) {
        setJump((j) => (j + key).slice(-2));
        e.preventDefault();
        return;
      }
      if (key === "Enter" && jump !== "") {
        go(Number(jump) - 1);
        setJump("");
        e.preventDefault();
        return;
      }
      if ((key === " " || key === "Enter") && isActivatable(e.target)) {
        return; // let the focused button/link do its job
      }
      switch (key) {
        case "ArrowRight":
        case "ArrowDown":
        case "PageDown":
          go(index + 1);
          break;
        case " ":
          go(e.shiftKey ? index - 1 : index + 1);
          break;
        case "ArrowLeft":
        case "ArrowUp":
        case "PageUp":
          go(index - 1);
          break;
        case "Home":
          go(0);
          break;
        case "End":
          go(total - 1);
          break;
        case "f":
        case "F":
          toggleFullscreen();
          break;
        case "p":
        case "P":
          setPresenter((p) => !p);
          break;
        case "l":
        case "L":
          setTheme((t) => (t === "dark" ? "light" : "dark"));
          break;
        case "t":
        case "T":
          toggleTimer();
          break;
        case "?":
        case "h":
          setHelp((h) => !h);
          break;
        case "Escape":
          setHelp(false);
          setJump("");
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, help, index, jump, toggleFullscreen, toggleTimer, total]);

  // Controls bar: visible after mouse movement, hidden after 2.5 s idle.
  useEffect(() => {
    const show = () => {
      setControlsVisible(true);
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setControlsVisible(false), 2500);
    };
    show();
    window.addEventListener("mousemove", show);
    return () => {
      window.removeEventListener("mousemove", show);
      window.clearTimeout(hideTimer.current);
    };
  }, []);

  const slideElapsed = (i: number): number =>
    (spent.current[i] ?? 0) + (running && i === index ? Math.max(0, now - enteredAt.current) : 0);

  const meta = SLIDES[index] as SlideMeta;

  return (
    <div className="fixed inset-0 flex flex-col bg-bg">
      {/* Progress bar: one clickable segment per slide. */}
      <nav aria-label="Slides" className="relative z-20 flex h-[14px] shrink-0 items-start gap-[3px] px-[3px] pt-[3px]">
        {SLIDES.map((s, i) => (
          <button
            key={s.id}
            type="button"
            tabIndex={-1}
            aria-label={`Go to slide ${i + 1}: ${s.title}`}
            aria-current={i === index ? "step" : undefined}
            onClick={() => go(i)}
            className={`h-[7px] flex-1 rounded-full ${i <= index ? (s.section === "ace" ? "bg-accent" : "bg-measured") : "bg-line"}`}
          />
        ))}
      </nav>

      <div
        className="grid min-h-0 flex-1"
        style={{ gridTemplateColumns: presenter ? "minmax(0, 1fr) 640px" : "minmax(0, 1fr)" }}
      >
        <div className="relative min-h-0">
          <Stage label={`Slide ${index + 1} of ${total}: ${meta.title}`}>
            {SLIDES.map((s, i) => {
              const Component = components[s.id];
              if (Component === undefined) {
                return null;
              }
              return (
                <div key={s.id} data-slide-index={i} hidden={i !== index} className="h-full w-full">
                  <Component meta={s} number={i + 1} total={total} active={i === index} />
                </div>
              );
            })}
          </Stage>
          {/* Click zones at the left and right edge. */}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Previous slide"
            onClick={() => go(index - 1)}
            className="absolute inset-y-0 left-0 w-[3%] cursor-w-resize opacity-0"
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label="Next slide"
            onClick={() => go(index + 1)}
            className="absolute inset-y-0 right-0 w-[3%] cursor-e-resize opacity-0"
          />
        </div>
        {presenter && (
          <PresenterPanel
            index={index}
            running={running}
            totalElapsed={SLIDES.reduce((sum, _s, i) => sum + slideElapsed(i), 0)}
            slideElapsed={slideElapsed(index)}
            sectionElapsed={SLIDES.reduce((sum, s, i) => (s.section === meta.section ? sum + slideElapsed(i) : sum), 0)}
            totalTarget={TOTAL_TARGET}
            onToggleTimer={toggleTimer}
            onClose={() => setPresenter(false)}
            onPrev={() => go(index - 1)}
            onNext={() => go(index + 1)}
          />
        )}
      </div>

      {/* Controls: appear on mouse movement or keyboard focus. */}
      <div
        className={`absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-line bg-elev/95 p-2 text-[15px] text-fg shadow-lg transition-opacity focus-within:opacity-100 ${
          controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <ControlButton onClick={() => go(index - 1)} label="Previous slide (Left arrow)">
          &#8249; Prev
        </ControlButton>
        <span className="tabular px-2 font-semibold" aria-live="polite">
          {index + 1} / {total}
        </span>
        <ControlButton onClick={() => go(index + 1)} label="Next slide (Right arrow)">
          Next &#8250;
        </ControlButton>
        <span className="mx-1 h-6 w-px bg-line" aria-hidden />
        <ControlButton onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))} label="Toggle light/dark theme (L)">
          {theme === "dark" ? "Light" : "Dark"}
        </ControlButton>
        <ControlButton onClick={toggleFullscreen} label="Toggle fullscreen (F)">
          Fullscreen
        </ControlButton>
        <ControlButton onClick={() => setPresenter((p) => !p)} label="Toggle presenter mode (P)">
          Presenter
        </ControlButton>
        <ControlButton onClick={() => setHelp(true)} label="Keyboard shortcuts (?)">
          Keys
        </ControlButton>
      </div>

      {jump !== "" && (
        <div className="absolute right-6 top-8 z-40 rounded-xl border-2 border-accent bg-elev px-5 py-3 text-[22px] font-semibold" role="status">
          Go to slide {jump} &#8629;
        </div>
      )}

      {help && <HelpOverlay onClose={() => setHelp(false)} />}
    </div>
  );
}

function ControlButton({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className="rounded-lg border border-transparent px-3 py-1.5 font-semibold hover:border-line"
    >
      {children}
    </button>
  );
}
