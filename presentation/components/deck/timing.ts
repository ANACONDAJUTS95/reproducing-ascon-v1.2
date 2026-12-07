/** Timer helpers for presenter mode. */

export type TimeState = "ok" | "warn" | "over";

/** ok up to the target, amber (warn) past it, red (over) past 125 % of it. */
export function timeState(elapsedMs: number, targetSeconds: number): TimeState {
  const ratio = elapsedMs / 1000 / targetSeconds;
  if (ratio > 1.25) {
    return "over";
  }
  if (ratio > 1) {
    return "warn";
  }
  return "ok";
}

export function mmss(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export const STATE_CLASS: Record<TimeState, string> = {
  ok: "text-ok",
  warn: "text-warn",
  over: "text-bad",
};

export const STATE_LABEL: Record<TimeState, string> = {
  ok: "on time",
  warn: "over target",
  over: "well over target",
};
