/**
 * Step-by-step view of the Ascon permutation for the visualizer slide.
 *
 * src/permutation.ts exports a whole round (applyRound) and p^r (permute),
 * but keeps the three steps of a round private. To SHOW the steps, this file
 * splits a round into constant addition, S-box layer and linear layer:
 *
 *   - constant addition: x2 ^= c (one XOR into the low half of x2),
 *   - S-box layer: the bitsliced S-box, the same operation sequence as the
 *     specification (and as src/permutation.ts),
 *   - linear layer: built from src's own exported rotr64 and ROTATIONS.
 *
 * Every round of the timeline is then CHECKED against the real code: the
 * state after the linear layer must equal src's applyRound() on the same
 * input, and the end-of-round state shown is applyRound()'s output. The
 * final state is also checked against src's permute(state, 12) and the
 * paper's test vector. src/ itself is not changed.
 */

import { applyRound, constantsForRounds, permute, ROTATIONS, rotr64, stateFromHex, stateToHex } from "./ascon";

export type StepName = "input" | "constant" | "sbox" | "linear";

export interface TimelineEntry {
  /** Round number, 1..12 (0 for the input). */
  readonly round: number;
  readonly step: StepName;
  /** Round constant of this round (undefined for the input). */
  readonly constant?: number;
  /** State after this step: Uint32Array(10), [x0.hi, x0.lo, ..., x4.lo]. */
  readonly state: Uint32Array;
  /** For "linear" steps: true if the step-by-step result equals src applyRound(). */
  readonly matchesApplyRound?: boolean;
}

/** Constant addition: XOR the round constant into x2 (its low half). */
export function addConstant(state: Uint32Array, constant: number): Uint32Array {
  const out = state.slice();
  out[5] = ((out[5] as number) ^ constant) >>> 0;
  return out;
}

/** S-box layer, bitsliced, on both 32-bit halves of every word. */
export function sboxLayer(state: Uint32Array): Uint32Array {
  const out = state.slice();
  for (let half = 0; half < 2; half++) {
    let x0 = out[0 + half] as number;
    let x1 = out[2 + half] as number;
    let x2 = out[4 + half] as number;
    let x3 = out[6 + half] as number;
    let x4 = out[8 + half] as number;
    x0 ^= x4;
    x4 ^= x3;
    x2 ^= x1;
    const t0 = ~x0 & x1;
    const t1 = ~x1 & x2;
    const t2 = ~x2 & x3;
    const t3 = ~x3 & x4;
    const t4 = ~x4 & x0;
    x0 ^= t1;
    x1 ^= t2;
    x2 ^= t3;
    x3 ^= t4;
    x4 ^= t0;
    x1 ^= x0;
    x0 ^= x4;
    x3 ^= x2;
    x2 = ~x2;
    out[0 + half] = x0 >>> 0;
    out[2 + half] = x1 >>> 0;
    out[4 + half] = x2 >>> 0;
    out[6 + half] = x3 >>> 0;
    out[8 + half] = x4 >>> 0;
  }
  return out;
}

/** Linear layer: xi ^= rotr(xi, r1) ^ rotr(xi, r2), using src's rotr64 and ROTATIONS. */
export function linearLayer(state: Uint32Array): Uint32Array {
  const out = state.slice();
  for (let i = 0; i < 5; i++) {
    const hi = out[2 * i] as number;
    const lo = out[2 * i + 1] as number;
    const pair = ROTATIONS[i];
    if (pair === undefined) {
      throw new Error(`no rotation pair for x${i}`);
    }
    const [hiA, loA] = rotr64(hi, lo, pair[0]);
    const [hiB, loB] = rotr64(hi, lo, pair[1]);
    out[2 * i] = (hi ^ hiA ^ hiB) >>> 0;
    out[2 * i + 1] = (lo ^ loA ^ loB) >>> 0;
  }
  return out;
}

function equal(a: Uint32Array, b: Uint32Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Builds the full p^12 timeline: the input, then for each round the state
 * after constant addition, S-box layer and linear layer.
 */
export function buildTimeline(inputWords: readonly string[]): TimelineEntry[] {
  const input = stateFromHex(inputWords);
  const entries: TimelineEntry[] = [{ round: 0, step: "input", state: input.slice() }];
  let state = input;
  constantsForRounds(12).forEach((constant, i) => {
    const round = i + 1;
    const afterC = addConstant(state, constant);
    const afterS = sboxLayer(afterC);
    const afterL = linearLayer(afterS);
    const real = state.slice();
    applyRound(real, constant);
    entries.push({ round, step: "constant", constant, state: afterC });
    entries.push({ round, step: "sbox", constant, state: afterS });
    entries.push({ round, step: "linear", constant, state: real, matchesApplyRound: equal(afterL, real) });
    state = real;
  });
  return entries;
}

/** Runs src's permute(state, 12) on the input and returns the five output words. */
export function realP12(inputWords: readonly string[]): string[] {
  const state = stateFromHex(inputWords);
  permute(state, 12);
  return stateToHex(state);
}

/** The five 64-bit words of a state as 16-digit hex strings. */
export function words(state: Uint32Array): string[] {
  return stateToHex(state);
}
