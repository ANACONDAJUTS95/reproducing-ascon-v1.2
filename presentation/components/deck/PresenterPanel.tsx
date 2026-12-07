"use client";

import { PRESENTERS, SLIDES } from "@/content/talk";
import { site } from "@/lib/site";
import { STATE_CLASS, STATE_LABEL, mmss, timeState } from "./timing";

export interface PresenterPanelProps {
  readonly index: number;
  /** Current build step (0 = title only) and the number of steps. */
  readonly step: number;
  readonly steps: number;
  readonly stepNote: string | undefined;
  readonly running: boolean;
  readonly totalElapsed: number;
  readonly slideElapsed: number;
  readonly sectionElapsed: number;
  readonly totalTarget: number;
  readonly onToggleTimer: () => void;
  readonly onClose: () => void;
  readonly onPrev: () => void;
  readonly onNext: () => void;
}

function Timer({ label, elapsed, target }: { label: string; elapsed: number; target: number }) {
  const state = timeState(elapsed, target);
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3">
      <div className="text-[15px] font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className={`tabular text-[34px] font-bold leading-tight ${STATE_CLASS[state]}`}>
        {mmss(elapsed)} <span className="text-[20px] font-semibold text-muted">/ {mmss(target * 1000)}</span>
      </div>
      <div className={`text-[15px] font-semibold ${STATE_CLASS[state]}`}>{STATE_LABEL[state]}</div>
    </div>
  );
}

/** Presenter mode (P): notes, timers, who speaks, what comes next. */
export function PresenterPanel(props: PresenterPanelProps) {
  const meta = SLIDES[props.index];
  if (meta === undefined) {
    return null;
  }
  const next = SLIDES[props.index + 1];
  const sectionTarget = SLIDES.filter((s) => s.section === meta.section).reduce((sum, s) => sum + s.target, 0);
  const speaker = meta.presenter === "both" ? `${PRESENTERS.ace.short} & ${PRESENTERS.feranz.short}` : PRESENTERS[meta.presenter].short;

  return (
    <aside aria-label="Presenter notes" data-allow-scroll="" className="relative z-10 flex min-h-0 flex-col gap-4 overflow-y-auto border-l-2 border-line bg-elev p-5 text-fg">
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <div className="text-[15px] font-semibold uppercase tracking-wide text-muted">
            Slide {props.index + 1} / {SLIDES.length} &middot; step {props.step} / {props.steps}
          </div>
          <div className="text-[26px] font-bold leading-tight">{meta.title}</div>
        </div>
        <div className="rounded-full bg-accent px-4 py-1 text-[22px] font-bold text-accent-ink">{speaker}</div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Timer label="This slide" elapsed={props.slideElapsed} target={meta.target} />
        <Timer label={`${PRESENTERS[meta.section].short}'s section`} elapsed={props.sectionElapsed} target={sectionTarget} />
        <Timer label="Whole talk" elapsed={props.totalElapsed} target={props.totalTarget} />
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={props.onPrev} className="rounded-lg border-2 border-line bg-card px-4 py-2 text-[18px] font-semibold">
          &#8249; Prev
        </button>
        <button type="button" onClick={props.onNext} className="rounded-lg border-2 border-line bg-card px-4 py-2 text-[18px] font-semibold">
          Next &#8250;
        </button>
        <button type="button" onClick={props.onToggleTimer} className="rounded-lg border-2 border-line bg-card px-4 py-2 text-[18px] font-semibold">
          {props.running ? "Reset timer (T)" : "Start timer (T)"}
        </button>
        <button
          type="button"
          onClick={() => window.open(window.location.pathname + window.location.hash, "ascon-audience", "popup")}
          className="rounded-lg border-2 border-line bg-card px-4 py-2 text-[18px] font-semibold"
        >
          Open audience window
        </button>
        <button type="button" onClick={props.onClose} className="rounded-lg border-2 border-line bg-card px-4 py-2 text-[18px] font-semibold">
          Close (P)
        </button>
      </div>

      <section aria-label="Current step" className="rounded-xl border-2 border-accent bg-card p-4">
        <h2 className="mb-1 text-[15px] font-semibold uppercase tracking-wide text-muted">
          Step {props.step} / {props.steps}
          {props.step < props.steps ? " · next press reveals step " + String(props.step + 1) : " · next press: next slide"}
        </h2>
        <p className="text-[21px] leading-snug">{props.stepNote ?? (props.step === 0 ? "Title only." : "No note for this step.")}</p>
        <div className="mt-3 flex gap-1" aria-hidden>
          {Array.from({ length: props.steps }, (_, i) => (
            <span key={i} className={`h-2 flex-1 rounded-full ${i < props.step ? "bg-accent" : "bg-line"}`} />
          ))}
        </div>
      </section>

      <section aria-label="Notes" className="rounded-xl border border-line bg-card p-4">
        <h2 className="mb-2 text-[15px] font-semibold uppercase tracking-wide text-muted">Notes</h2>
        <ul className="space-y-2 text-[21px] leading-snug">
          {meta.notes(site).map((n, i) => (
            <li key={i} className="flex gap-3">
              <span aria-hidden className="mt-[0.5em] h-2 w-2 shrink-0 rounded-full bg-accent" />
              <span>{n}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="rounded-xl border border-line bg-card p-4 text-[18px]">
        <span className="font-semibold text-muted">Next: </span>
        {next === undefined ? (
          "end of talk"
        ) : (
          <>
            {next.title}{" "}
            <span className="text-muted">
              ({next.presenter === "both" ? "both" : PRESENTERS[next.presenter].short}, {next.target} s)
            </span>
          </>
        )}
      </div>
      {!props.running && <p className="text-[16px] text-muted">The timer starts when you leave the title slide, or press T.</p>}
    </aside>
  );
}
