"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { PRESENTERS, type PresenterKey } from "@/content/talk";

/** Slide canvas size. Every slide is laid out at 1920x1080 and scaled to fit. */
export const CANVAS_W = 1920;
export const CANVAS_H = 1080;

export function PresenterBadge({ who }: { who: PresenterKey | "both" }) {
  const label = who === "both" ? `${PRESENTERS.ace.short} & ${PRESENTERS.feranz.short}` : PRESENTERS[who].short;
  return (
    <div
      className="ml-auto flex shrink-0 items-center gap-3 rounded-full border-2 border-line bg-elev px-6 py-2 text-[26px] font-semibold text-fg"
      aria-label={`Presenter: ${label}`}
    >
      <span aria-hidden className="inline-block h-4 w-4 rounded-full bg-accent" />
      {label}
    </div>
  );
}

export interface SlideShellProps {
  readonly title: ReactNode;
  readonly kicker?: ReactNode;
  readonly presenter: PresenterKey | "both";
  readonly number: number;
  readonly total: number;
  /** Repository files the numbers on this slide come from. */
  readonly source?: ReactNode;
  readonly children: ReactNode;
  readonly hideTitle?: boolean;
}

/** The frame of one slide: title, presenter badge, body, source line, number. */
export function SlideShell({ title, kicker, presenter, number, total, source, children, hideTitle }: SlideShellProps) {
  return (
    <div className="flex h-full w-full flex-col bg-bg px-[104px] pb-[40px] pt-[64px] text-fg">
      <header className="flex items-start justify-between gap-10">
        <div className={hideTitle === true ? "sr-only" : "min-w-0"}>
          {kicker !== undefined && <p className="mb-2 text-[28px] font-semibold uppercase tracking-[0.08em] text-accent">{kicker}</p>}
          <h1 className="text-[68px] font-bold leading-[1.08] tracking-tight">{title}</h1>
        </div>
        <PresenterBadge who={presenter} />
      </header>
      <div data-slide-body className="mt-8 min-h-0 flex-1 overflow-hidden">
        {children}
      </div>
      <footer className="mt-4 flex items-end justify-between gap-8 text-[21px] leading-snug text-muted">
        <div className="min-w-0">{source !== undefined && <span>Source: {source}</span>}</div>
        <div className="tabular shrink-0 text-[24px] font-semibold">
          {number} / {total}
        </div>
      </footer>
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost";

export function Button({
  variant = "secondary",
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  const styles: Record<ButtonVariant, string> = {
    primary: "bg-accent text-accent-ink border-accent hover:brightness-110",
    secondary: "bg-card text-fg border-line hover:border-accent",
    ghost: "bg-transparent text-fg border-transparent hover:border-line",
  };
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-3 rounded-xl border-2 px-7 py-3 text-[28px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${styles[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-2xl border-2 border-line bg-card p-7 ${className}`}>{children}</div>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-3">
      <span className="spinner" aria-hidden />
      <span>{label}</span>
    </span>
  );
}

/** A check or cross with text, coloured by outcome. */
export function Verdict({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold ${ok ? "text-ok" : "text-bad"}`}>
      <span aria-hidden>{ok ? "✓" : "✗"}</span>
      {children}
    </span>
  );
}

export function Bullets({ items, className = "" }: { items: readonly ReactNode[]; className?: string }) {
  return (
    <ul className={`space-y-5 text-[38px] leading-snug ${className}`}>
      {items.map((item, i) => (
        <li key={i} className="flex gap-5">
          <span aria-hidden className="mt-[0.55em] h-3 w-3 shrink-0 rounded-full bg-accent" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** Small "paper figure" panel: a PNG from paper/figures on a white background. */
export function PaperFigure({ name, alt, caption, height }: { name: string; alt: string; caption: string; height: number }) {
  return (
    <figure className="flex h-full flex-col items-center gap-3">
      <div className="rounded-xl bg-white p-4" style={{ height }}>
        <img src={`figures/${name}.png`} alt={alt} className="h-full w-auto" />
      </div>
      <figcaption className="text-[22px] text-muted">{caption}</figcaption>
    </figure>
  );
}
