/**
 * Small shared helpers for the Milestone 2 tests and report script:
 * a seeded random generator, byte comparison with a useful error message,
 * and a permutation wrapper that counts calls.
 */

import { permute } from "../../src/permutation.js";
import type { RoundCount } from "../../src/constants.js";
import type { PermutationFn } from "../../src/aead.js";
import { bytesToHex } from "../../src/hex.js";

/**
 * Seeded pseudo-random generator (mulberry32).
 *
 * A FIXED seed makes every test run use exactly the same "random" inputs,
 * which keeps the study reproducible. Not cryptographically secure; only
 * used to choose test inputs.
 *
 * @param seed - Any 32-bit integer.
 * @returns A function that returns a new unsigned 32-bit number per call.
 */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/**
 * Makes an array of pseudo-random bytes.
 *
 * @param rng - Generator from createRng.
 * @param length - Number of bytes.
 * @returns New Uint8Array.
 */
export function randomBytes(rng: () => number, length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = rng() & 0xff;
  }
  return bytes;
}

/**
 * Finds the first index where two byte arrays differ.
 *
 * @param a - First array.
 * @param b - Second array.
 * @returns The first differing index, the shorter length if one is a prefix
 *   of the other, or -1 if they are identical.
 */
export function firstDifference(a: Uint8Array, b: Uint8Array): number {
  const shorter = Math.min(a.length, b.length);
  for (let i = 0; i < shorter; i++) {
    if (a[i] !== b[i]) {
      return i;
    }
  }
  return a.length === b.length ? -1 : shorter;
}

/**
 * Throws a descriptive error if two byte arrays differ.
 *
 * The message names the test case and the first differing byte position,
 * which is far more useful than a dump of two long arrays.
 *
 * @param actual - What the implementation produced.
 * @param expected - The known-correct value.
 * @param label - Context, e.g. "Ascon-128 Count = 34 encrypt".
 * @throws Error when the arrays differ.
 */
export function assertBytesEqual(actual: Uint8Array, expected: Uint8Array, label: string): void {
  const index = firstDifference(actual, expected);
  if (index === -1) {
    return;
  }
  const got = index < actual.length ? actual[index]!.toString(16).padStart(2, "0") : "(end)";
  const want = index < expected.length ? expected[index]!.toString(16).padStart(2, "0") : "(end)";
  throw new Error(
    `${label}: first differing byte at index ${index} (expected ${want}, got ${got}); ` +
      `lengths expected ${expected.length}, got ${actual.length}\n` +
      `  expected ${bytesToHex(expected)}\n  actual   ${bytesToHex(actual)}`,
  );
}

/**
 * Returns a copy of `bytes` with one bit flipped.
 *
 * @param bytes - Source array (not modified).
 * @param bitIndex - Which bit to flip (0 = most significant bit of byte 0).
 * @returns A new array differing from `bytes` in exactly one bit.
 */
export function flipBit(bytes: Uint8Array, bitIndex: number): Uint8Array {
  const copy = bytes.slice();
  const byteIndex = Math.floor(bitIndex / 8);
  copy[byteIndex] = copy[byteIndex]! ^ (0x80 >>> (bitIndex % 8));
  return copy;
}

/** A permutation wrapper plus the tally of how often each round count was used. */
export interface CountingPermutation {
  /** Drop-in replacement for permute(): counts, then calls the real permute(). */
  readonly permutation: PermutationFn;
  /** Map from round count (6, 8, 12) to number of calls. */
  readonly calls: Map<number, number>;
}

/**
 * Creates a permutation that counts its calls by round number and then
 * runs the REAL permute(), so results stay correct.
 *
 * This is "dependency injection": the counting code lives here in the
 * tests, and permute() itself has no counter.
 *
 * @returns The counting permutation and its tally.
 */
export function createCountingPermutation(): CountingPermutation {
  const calls = new Map<number, number>();
  const permutation: PermutationFn = (state: Uint32Array, rounds: RoundCount): void => {
    calls.set(rounds, (calls.get(rounds) ?? 0) + 1);
    permute(state, rounds);
  };
  return { permutation, calls };
}

/**
 * Builds the byte sequence start, start+1, start+2, ... (`length` bytes),
 * the counting pattern the LWC KAT files use for their inputs.
 *
 * The v1.2 KATs count from 00 for both PT and AD. The SP 800-232 AEAD KATs
 * use different starting bytes (nonce 10.., PT 20.., AD 30..).
 *
 * @param length - Number of bytes.
 * @param start - First byte value (default 0x00).
 * @returns New Uint8Array.
 */
export function sequentialBytes(length: number, start = 0): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = (start + i) & 0xff;
  }
  return bytes;
}
