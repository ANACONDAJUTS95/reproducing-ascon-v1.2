"use client";

import { MotionConfig, motion } from "framer-motion";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { SLIDES, TOTAL_TARGET, type SlideMeta } from "@/content/talk";
import { useBusyFlag } from "@/lib/busy";
import { applyNav, clampPos, formatHash, keyAction, parseHash, wheelAction, type Action, type Pos } from "@/lib/nav";
import { site } from "@/lib/site";
import { Background } from "./Background";
import { HelpOverlay } from "./HelpOverlay";
import { PresenterPanel } from "./PresenterPanel";
import { Stage } from "./Stage";
import { DeckNavContext, EASE, SLIDE_SECONDS, StepProvider } from "./steps";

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
const MOTION_KEY = "ascon-deck-motion";

/** Build steps per slide, from content/talk.ts. */
const COUNTS: readonly number[] = SLIDES.map((s) => s.steps.length);

function stepNote(meta: SlideMeta, step: number): string | undefined {
  const note = meta.steps[step - 1]?.note;
  return typeof note === "function" ? note(site) : note;
}

export function Deck({ components }: { components: Readonly<Record<string, ComponentType<SlideProps>>> }) {
  const total = SLIDES.length;
  const [pos, setPos] = useState<Pos>({ slide: 0, step: 0 });
  const [presenter, setPresenter] = useState(false);
  const [help, setHelp] = useState(false);
  const [theme, setTheme] = useState<Theme>("dark");
  const [motionOn, setMotionOn] = useState(true);
  const [jump, setJump] = useState("");
  const [controlsVisible, setControlsVisible] = useState(false);
  const [now, setNow] = useState(0);
  const [running, setRunning] = useState(false);
  const busy = useBusyFlag();

  // Time spent per slide (ms) while the timer runs.
  const spent = useRef<number[]>(SLIDES.map(() => 0));
  const enteredAt = useRef(0);
  const shownIndex = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const remote = useRef(false);
  const hideTimer = useRef<number | undefined>(undefined);
  /** Steps revealed on each slide when it was last on screen (kept while it fades out). */
  const lastRevealed = useRef<number[]>(SLIDES.map((s) => s.steps.length));

  const index = pos.slide;

  // --- initial state: URL hash, saved theme, motion preference --------------
  useEffect(() => {
    const fromHash = parseHash(window.location.hash, COUNTS);
    if (fromHash !== null) {
      setPos(fromHash);
    }
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") {
        setTheme(saved);
      }
      const m = window.localStorage.getItem(MOTION_KEY);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setMotionOn(m === "on" ? true : m === "off" ? false : !reduced);
    } catch {
      // storage unavailable: keep the defaults
    }
    const onHash = () => {
      const p = parseHash(window.location.hash, COUNTS);
      if (p !== null) {
        setPos(p);
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.motion = motionOn ? "on" : "off";
  }, [motionOn]);

  // --- sync between windows (presenter window <-> audience window) ---------
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") {
      return;
    }
    const ch = new BroadcastChannel(CHANNEL);
    channel.current = ch;
    ch.onmessage = (event: MessageEvent<{ type: string; slide: number; step: number }>) => {
      if (event.data.type === "goto" && Number.isInteger(event.data.slide) && Number.isInteger(event.data.step)) {
        remote.current = true;
        setPos(clampPos({ slide: event.data.slide, step: event.data.step }, COUNTS));
      }
    };
    return () => {
      ch.close();
      channel.current = null;
    };
  }, []);

  // --- on every position change: hash (#/slide/step) and broadcast ---------
  useEffect(() => {
    lastRevealed.current[pos.slide] = pos.step;
    const hash = formatHash(pos);
    if (window.location.hash !== hash) {
      window.history.replaceState(null, "", hash);
    }
    if (remote.current) {
      remote.current = false;
    } else {
      channel.current?.postMessage({ type: "goto", slide: pos.slide, step: pos.step });
    }
    document.documentElement.dataset.pos = `${pos.slide + 1}/${pos.step}`;
  }, [pos]);

  // --- on every slide change: timer bookkeeping and title -------------------
  useEffect(() => {
    const t = Date.now();
    const from = shownIndex.current;
    if (running) {
      spent.current[from] = (spent.current[from] ?? 0) + (t - enteredAt.current);
    } else if (from === 0 && index > 0) {
      // Start the timer automatically when leaving the title slide.
      spent.current = SLIDES.map(() => 0);
      setRunning(true);
    }
    enteredAt.current = t;
    shownIndex.current = index;
    setNow(t);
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

  // Overflow check of the visible slide (exposed for automated checks): any
  // visible element outside the slide body or the 16:9 canvas counts.
  // Hidden build steps are ignored (they are transparent and offset).
  useEffect(() => {
    const check = () => {
      const root = document.querySelector<HTMLElement>(`[data-slide-index="${index}"]`);
      const body = root?.querySelector<HTMLElement>("[data-slide-body]") ?? null;
      if (root === null) {
        return;
      }
      const canvas = root.getBoundingClientRect();
      const clip = body?.getBoundingClientRect() ?? canvas;
      const over = Array.from(root.querySelectorAll<HTMLElement>("*")).some((el) => {
        if (el.closest('[data-shown="false"]') !== null) {
          return false;
        }
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) {
          return false;
        }
        // Text cut off with an ellipsis also counts as overflow.
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow === "ellipsis") {
          return true;
        }
        const outOfCanvas = r.right > canvas.right + 1 || r.bottom > canvas.bottom + 1 || r.left < canvas.left - 1 || r.top < canvas.top - 1;
        const inBody = body !== null && body.contains(el);
        const outOfBody = inBody && (r.right > clip.right + 1 || r.bottom > clip.bottom + 1 || r.left < clip.left - 1 || r.top < clip.top - 1);
        return outOfCanvas || outOfBody;
      });
      document.documentElement.dataset.overflow = over ? (SLIDES[index]?.id ?? "?") : "none";
    };
    check();
    const id = window.setInterval(check, 300);
    return () => window.clearInterval(id);
  }, [index]);

  const dispatch = useCallback((action: Action) => {
    setPos((p) => applyNav(p, action, COUNTS));
  }, []);
  const next = useCallback(() => dispatch({ type: "next" }), [dispatch]);
  const prev = useCallback(() => dispatch({ type: "prev" }), [dispatch]);
  const goSlide = useCallback((i: number) => setPos(clampPos({ slide: i, step: 0 }, COUNTS)), []);

  const toggleTimer = useCallback(() => {
    spent.current = SLIDES.map(() => 0);
    enteredAt.current = Date.now();
    setNow(Date.now());
    setRunning((r) => !r);
  }, []);

  const toggleMotion = useCallback(() => {
    setMotionOn((m) => {
      try {
        window.localStorage.setItem(MOTION_KEY, m ? "off" : "on");
      } catch {
        // ignore
      }
      return !m;
    });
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
      const target = e.target instanceof HTMLElement ? e.target : null;
      const action = keyAction(
        {
          key: e.key,
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          targetTag: target?.tagName,
          targetEditable: target?.isContentEditable,
        },
        jump !== "",
      );
      if (action === null) {
        return;
      }
      if (help && action.type !== "help" && action.type !== "escape") {
        return;
      }
      e.preventDefault();
      switch (action.type) {
        case "digit":
          setJump((j) => (j + action.digit).slice(-2));
          break;
        case "jump":
          goSlide(Number(jump) - 1);
          setJump("");
          break;
        case "next":
        case "prev":
        case "first":
        case "last":
          dispatch(action);
          break;
        case "fullscreen":
          toggleFullscreen();
          break;
        case "presenter":
          setPresenter((p) => !p);
          break;
        case "theme":
          setTheme((t) => (t === "dark" ? "light" : "dark"));
          break;
        case "timer":
          toggleTimer();
          break;
        case "motion":
          toggleMotion();
          break;
        case "help":
          setHelp((h) => !h);
          break;
        case "escape":
          setHelp(false);
          setJump("");
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch, goSlide, help, jump, toggleFullscreen, toggleMotion, toggleTimer]);

  // --- wheel / trackpad: never navigate, never scroll the page --------------
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const scrollable = e.target instanceof Element && e.target.closest("[data-allow-scroll]") !== null;
      if (!scrollable && wheelAction(e).preventDefault) {
        e.preventDefault();
      }
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);

  // Controls bar: visible after mouse movement, hidden after 2.5 s idle.
  useEffect(() => {
    const show = () => {
      setControlsVisible(true);
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setControlsVisible(false), 2500);
    };
    window.addEventListener("mousemove", show);
    return () => {
      window.removeEventListener("mousemove", show);
      window.clearTimeout(hideTimer.current);
    };
  }, []);

  const slideElapsed = (i: number): number =>
    (spent.current[i] ?? 0) + (running && i === index ? Math.max(0, now - enteredAt.current) : 0);

  const meta = SLIDES[index] as SlideMeta;
  const nav = useMemo(() => ({ prev, next }), [prev, next]);
  const bgReason = !motionOn ? "static" : busy ? "paused" : "running";

  return (
    <MotionConfig reducedMotion={motionOn ? "never" : "always"}>
      <DeckNavContext.Provider value={nav}>
        <div className="fixed inset-0 flex flex-col overflow-hidden">
          <Background mood={meta.section} calm={meta.calm === true} running={bgReason === "running"} reason={bgReason} theme={theme} />

          {/* Progress bar: one clickable segment per slide; the current one fills step by step. */}
          <nav aria-label="Slides" className="relative z-20 flex h-[14px] shrink-0 items-start gap-[3px] px-[3px] pt-[3px]">
            {SLIDES.map((s, i) => {
              const fill = i < index ? 1 : i > index ? 0 : (pos.step + 1) / (s.steps.length + 1);
              return (
                <button
                  key={s.id}
                  type="button"
                  tabIndex={-1}
                  aria-label={`Go to slide ${i + 1}: ${s.title}`}
                  aria-current={i === index ? "step" : undefined}
                  onClick={() => goSlide(i)}
                  className="relative h-[7px] flex-1 overflow-hidden rounded-full bg-line"
                >
                  <span
                    className={`absolute inset-y-0 left-0 rounded-full ${s.section === "ace" ? "bg-accent" : "bg-measured"}`}
                    style={{ width: `${fill * 100}%`, transition: motionOn ? "width 0.4s cubic-bezier(0.22, 1, 0.36, 1)" : "none" }}
                  />
                </button>
              );
            })}
          </nav>

          <div className="relative grid min-h-0 flex-1" style={{ gridTemplateColumns: presenter ? "minmax(0, 1fr) 640px" : "minmax(0, 1fr)" }}>
            <div className="relative min-h-0">
              <Stage label={`Slide ${index + 1} of ${total}: ${meta.title}`}>
                <SlideLayer components={components} pos={pos} motionOn={motionOn} lastRevealed={lastRevealed.current} />
              </Stage>
              {/* Click zones at the left and right edge. */}
              <button type="button" tabIndex={-1} aria-label="Previous" onClick={prev} className="absolute inset-y-0 left-0 w-[3%] cursor-w-resize opacity-0" />
              <button type="button" tabIndex={-1} aria-label="Next" onClick={next} className="absolute inset-y-0 right-0 w-[3%] cursor-e-resize opacity-0" />
            </div>
            {presenter && (
              <PresenterPanel
                index={index}
                step={pos.step}
                steps={meta.steps.length}
                stepNote={stepNote(meta, pos.step)}
                running={running}
                totalElapsed={SLIDES.reduce((sum, _s, i) => sum + slideElapsed(i), 0)}
                slideElapsed={slideElapsed(index)}
                sectionElapsed={SLIDES.reduce((sum, s, i) => (s.section === meta.section ? sum + slideElapsed(i) : sum), 0)}
                totalTarget={TOTAL_TARGET}
                onToggleTimer={toggleTimer}
                onClose={() => setPresenter(false)}
                onPrev={prev}
                onNext={next}
              />
            )}
          </div>

          {/* Controls: appear on mouse movement or keyboard focus. */}
          <div
            className={`absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-line bg-elev/95 p-2 text-[15px] text-fg shadow-lg transition-opacity focus-within:opacity-100 ${
              controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
            }`}
          >
            <ControlButton onClick={prev} label="Previous (Left arrow)">
              &#8249; Prev
            </ControlButton>
            <span className="tabular px-2 font-semibold" aria-live="polite">
              {index + 1} / {total}
              {meta.steps.length > 0 && (
                <span className="font-normal text-muted">
                  {" "}
                  &middot; step {pos.step}/{meta.steps.length}
                </span>
              )}
            </span>
            <ControlButton onClick={next} label="Next (Right arrow)">
              Next &#8250;
            </ControlButton>
            <span className="mx-1 h-6 w-px bg-line" aria-hidden />
            <ControlButton onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))} label="Toggle light/dark theme (L)">
              {theme === "dark" ? "Light" : "Dark"}
            </ControlButton>
            <ControlButton onClick={toggleMotion} label="Toggle motion (M)">
              Motion {motionOn ? "on" : "off"}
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
      </DeckNavContext.Provider>
    </MotionConfig>
  );
}


/**
 * All slides, stacked; only the active one is visible. Memoised so that the
 * presenter timer ticks (every 500 ms) never re-render the slides.
 */
const SlideLayer = memo(function SlideLayer({
  components,
  pos,
  motionOn,
  lastRevealed,
}: {
  components: Readonly<Record<string, ComponentType<SlideProps>>>;
  pos: Pos;
  motionOn: boolean;
  lastRevealed: readonly number[];
}) {
  const index = pos.slide;
  const total = SLIDES.length;
  const slideSeconds = motionOn ? SLIDE_SECONDS : 0;
  return (
    <>
                {SLIDES.map((s, i) => {
                  const Component = components[s.id];
                  if (Component === undefined) {
                    return null;
                  }
                  const active = i === index;
                  const revealed = active ? pos.step : i > index ? 0 : (lastRevealed[i] ?? s.steps.length);
                  const off = motionOn ? 72 : 0;
                  return (
                    <motion.div
                      key={s.id}
                      data-slide-index={i}
                      data-active={active ? "true" : "false"}
                      className="absolute inset-0"
                      // Visibility is switched by CSS, delayed until the exit fade has
                      // finished, so it never depends on an animation callback.
                      style={{
                        visibility: active ? "visible" : "hidden",
                        transition: active ? "visibility 0s" : `visibility 0s linear ${slideSeconds}s`,
                      }}
                      inert={!active}
                      aria-hidden={active ? undefined : true}
                      initial={false}
                      animate={active ? "active" : i < index ? "before" : "after"}
                      variants={{
                        active: { opacity: 1, x: 0, scale: 1, transition: { duration: slideSeconds, ease: EASE } },
                        before: {
                          opacity: 0,
                          x: -off,
                          scale: motionOn ? 0.985 : 1,
                          transition: { duration: slideSeconds, ease: EASE },
                        },
                        after: {
                          opacity: 0,
                          x: off,
                          scale: motionOn ? 0.985 : 1,
                          transition: { duration: slideSeconds, ease: EASE },
                        },
                      }}
                    >
                      <StepProvider value={{ ids: s.steps.map((x) => x.id), revealed, motion: motionOn }}>
                        <Component meta={s} number={i + 1} total={total} active={active} />
                      </StepProvider>
                    </motion.div>
                  );
                })}
    </>
  );
});

function ControlButton({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} title={label} className="rounded-lg border border-transparent px-3 py-1.5 font-semibold hover:border-line">
      {children}
    </button>
  );
}
