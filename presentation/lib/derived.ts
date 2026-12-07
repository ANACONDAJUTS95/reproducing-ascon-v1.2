/**
 * Values derived on the site from the data file and from src/variants.ts.
 * Nothing here is typed in: each value is computed from repository data.
 */

import { ASCON_128A_V12, ASCON_128_V12, ASCON_HASH_V12, type AeadVariant, type HashVariant } from "./ascon";
import type { Num, SiteData, SlowdownRow } from "./data-types";

export interface Workload {
  readonly name: string;
  /** Rounds per absorbed block (b for AEAD data, 12 for hashing). */
  readonly rounds: number;
  /** Rate in bits. */
  readonly rateBits: number;
  /** W = b / (r/8): permutation rounds per message byte. */
  readonly w: number;
}

function aead(v: AeadVariant): Workload {
  return { name: v.name, rounds: v.roundsB, rateBits: v.rateBytes * 8, w: v.roundsB / v.rateBytes };
}

function hash(v: HashVariant): Workload {
  return { name: v.name, rounds: v.rounds, rateBits: v.rateBytes * 8, w: v.rounds / v.rateBytes };
}

/** Theory model, read from the parameter sets in src/variants.ts. */
export function workloads(): { a128: Workload; a128a: Workload; hash: Workload; r128over128a: number; hashOver128: number } {
  const a128 = aead(ASCON_128_V12);
  const a128a = aead(ASCON_128A_V12);
  const h = hash(ASCON_HASH_V12);
  return { a128, a128a, hash: h, r128over128a: a128.w / a128a.w, hashOver128: h.w / a128.w };
}

const isLong = (r: SlowdownRow): boolean => r.size.startsWith("16384");

function extremes(rows: readonly SlowdownRow[]): { min: Num; max: Num } {
  const sorted = [...rows].sort((a, b) => a.ratio.value - b.ratio.value);
  const min = sorted[0];
  const max = sorted.at(-1);
  if (min === undefined || max === undefined) {
    throw new Error("no slowdown rows");
  }
  return { min: min.ratio, max: max.ratio };
}

/** TypeScript vs C opt64 on long messages (16384 B vs C's 2048 B). */
export function gapToC(d: SiteData): { readableMax: Num; tunedMin: Num; tunedMax: Num } {
  const readable = extremes(d.ts.readableVsC.filter(isLong));
  const tuned = extremes(d.ts.tunedVsC.filter(isLong));
  return { readableMax: readable.max, tunedMin: tuned.min, tunedMax: tuned.max };
}

/** Mode-layer share (tuned permutation) range over all measured sizes. */
export function modeShareRange(d: SiteData): { min: Num; max: Num } {
  const sorted = [...d.modeShare.rows].sort((a, b) => a.shareTuned.value - b.shareTuned.value);
  const min = sorted[0];
  const max = sorted.at(-1);
  if (min === undefined || max === undefined) {
    throw new Error("no mode-share rows");
  }
  return { min: min.shareTuned, max: max.shareTuned };
}

/** First and last rows of the AES-GCM comparison (smallest / largest size). */
export function aesEnds(d: SiteData): { small: SiteData["aes"]["rows"][number]; large: SiteData["aes"]["rows"][number] } {
  const small = d.aes.rows[0];
  const large = d.aes.rows.at(-1);
  if (small === undefined || large === undefined) {
    throw new Error("no AES rows");
  }
  return { small, large };
}

export function ratioRow(d: SiteData, prefix: string): SiteData["ratios"]["rows"][number] {
  const row = d.ratios.rows.find((r) => r.label.startsWith(prefix));
  if (row === undefined) {
    throw new Error(`ratio row "${prefix}" missing`);
  }
  return row;
}

export function profilePercent(d: SiteData, fnPrefix: string): Num {
  const row = d.perf.readableProfile.find((r) => r.fn.startsWith(fnPrefix));
  if (row === undefined) {
    throw new Error(`profile row "${fnPrefix}" missing`);
  }
  return row.percent;
}

/** Formats a computed ratio with two decimals. */
export const fmt2 = (x: number): string => x.toFixed(2);

/** "37.2 %" and "73.5 %" -> "37.2–73.5 %": the same two numbers written as one range. */
export function pctRange(min: string, max: string): string {
  return `${min.replace(/\s*%$/, "")}–${max}`;
}
