"use client";

import type { ReactNode } from "react";
import { Step } from "../deck/steps";

export interface PairBar {
  readonly label: ReactNode;
  readonly paper: { readonly value: number; readonly text: string; readonly approx?: boolean };
  readonly measured: { readonly value: number; readonly text: ReactNode };
  readonly theory?: { readonly value: number; readonly text: string };
}

/**
 * Paper vs measured bars, one row per ratio. Each row has its own scale
 * (the ratios differ by an order of magnitude), so compare within a row.
 */
/** With `steps`, row i is build step steps[i]. */
export function PairBars({ rows, steps }: { rows: readonly PairBar[]; steps?: readonly string[] }) {
  return (
    <div className="flex flex-col gap-7">
      {rows.map((row, i) => {
        const max = Math.max(row.paper.value, row.measured.value, row.theory?.value ?? 0) * 1.08;
        const frac = (v: number) => v / max;
        return (
          <Step key={i} id={steps?.[i] ?? `row-${i}`} className="grid grid-cols-[520px_1fr] items-center gap-8">
            <div className="text-[28px] font-semibold leading-tight">{row.label}</div>
            <div className="flex flex-col gap-2">
              <Bar fraction={frac(row.paper.value)} color="var(--paper)" dashed={row.paper.approx === true}>
                <span className="text-paper">Paper {row.paper.text}</span>
              </Bar>
              <Bar fraction={frac(row.measured.value)} color="var(--measured)">
                <span className="text-measured">Ours {row.measured.text}</span>
              </Bar>
              {row.theory !== undefined && (
                <Bar fraction={frac(row.theory.value)} color="var(--theory)">
                  <span className="text-theory">Theory {row.theory.text}</span>
                </Bar>
              )}
            </div>
          </Step>
        );
      })}
    </div>
  );
}

/** Width kept free to the right of the longest bar for its value label. */
const LABEL_SPACE = 400;

function Bar({ fraction, color, dashed, children }: { fraction: number; color: string; dashed?: boolean; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <div
        className="h-[34px] shrink-0 rounded-md"
        style={{
          width: `calc((100% - ${LABEL_SPACE}px) * ${fraction})`,
          background: dashed === true ? "transparent" : color,
          border: dashed === true ? `4px dashed ${color}` : undefined,
        }}
      />
      <span className="tabular whitespace-nowrap text-[28px] font-bold">{children}</span>
    </div>
  );
}

export interface HBar {
  readonly label: ReactNode;
  readonly value: number;
  readonly text: ReactNode;
  readonly color?: string;
}

/** Simple horizontal bars on a shared linear scale. */
export function HBars({ rows, labelWidth = 360, valueWidth = 240, barHeight = 40, fontSize = 28 }: {
  rows: readonly HBar[];
  labelWidth?: number;
  valueWidth?: number;
  barHeight?: number;
  fontSize?: number;
}) {
  const max = Math.max(...rows.map((r) => r.value));
  return (
    <div className="flex flex-col gap-3" style={{ fontSize }}>
      {rows.map((r, i) => (
        <div key={i} className="grid items-center gap-5" style={{ gridTemplateColumns: `${labelWidth}px 1fr ${valueWidth}px` }}>
          <div className="truncate font-semibold">{r.label}</div>
          <div className="h-full">
            <div
              className="rounded-md"
              style={{ height: barHeight, width: `${Math.max(0.4, (r.value / max) * 100)}%`, background: r.color ?? "var(--measured)" }}
            />
          </div>
          <div className="tabular text-right font-bold">{r.text}</div>
        </div>
      ))}
    </div>
  );
}
