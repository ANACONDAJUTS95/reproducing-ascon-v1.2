/**
 * Ascon v1.2 permutation p^r — simple BigInt REFERENCE version.
 *
 * This file exists only to cross-check the main implementation in
 * `permutation.ts`. It follows the specification as literally as possible,
 * using one BigInt per 64-bit word, so it is easy to compare line by line
 * with the paper. It is much slower than the Uint32 version.
 *
 * SECURITY NOTE: JavaScript cannot guarantee constant-time execution
 * (BigInt arithmetic in particular is variable-time). This code is for
 * correctness checking only. Do not use it to protect real secrets.
 *
 * WHY MASK EVERYTHING? A BigInt has no fixed width: shifting left can grow
 * it beyond 64 bits, and `~x` is NEGATIVE (it means -x - 1). To act like
 * a real 64-bit register, every result is ANDed with 2^64 - 1, which keeps
 * exactly the lowest 64 bits.
 */

import { ROTATIONS, STATE_WORDS, constantsForRounds, assertRoundCount, type RoundCount } from "./constants.js";

/** 2^64 - 1: a 64-bit value with every bit set. */
export const MASK64 = 0xffffffffffffffffn;

/**
 * Keeps only the lowest 64 bits of a BigInt.
 *
 * @param value - Any BigInt (may be negative or wider than 64 bits).
 * @returns The value reduced to the range 0 .. 2^64 - 1.
 */
function mask64(value: bigint): bigint {
  return value & MASK64;
}

/**
 * Rotates a 64-bit BigInt word to the right by `n` bits.
 *
 * Bits shifted out on the right are shifted back in on the left:
 *   rotr(x, n) = (x >> n) | (x << (64 - n)), masked to 64 bits.
 *
 * @param word - A value in the range 0 .. 2^64 - 1.
 * @param n - Rotation amount, 0 < n < 64.
 * @returns The rotated word.
 * @throws RangeError for an unsupported rotation amount.
 */
export function rotr64Big(word: bigint, n: number): bigint {
  if (!Number.isInteger(n) || n <= 0 || n >= 64) {
    throw new RangeError(`rotr64Big supports 0 < n < 64, got ${n}`);
  }
  const shift = BigInt(n);
  const right = word >> shift;
  const left = mask64(word << (64n - shift));
  return mask64(right | left);
}

/**
 * Applies ONE round (constant addition, S-box layer, linear layer)
 * to a state of five BigInt words, in place.
 *
 * @param state - Array of five BigInts [x0, x1, x2, x3, x4], modified in place.
 * @param constant - The round constant for this round (0 .. 0xff).
 */
export function applyRoundBigInt(state: bigint[], constant: number): void {
  let x0 = state[0] as bigint;
  let x1 = state[1] as bigint;
  let x2 = state[2] as bigint;
  let x3 = state[3] as bigint;
  let x4 = state[4] as bigint;

  // 1) Constant addition.
  x2 = mask64(x2 ^ BigInt(constant));

  // 2) S-box layer (bitsliced: all 64 columns at once).
  x0 = mask64(x0 ^ x4);
  x4 = mask64(x4 ^ x3);
  x2 = mask64(x2 ^ x1);

  const t0 = mask64(mask64(~x0) & x1);
  const t1 = mask64(mask64(~x1) & x2);
  const t2 = mask64(mask64(~x2) & x3);
  const t3 = mask64(mask64(~x3) & x4);
  const t4 = mask64(mask64(~x4) & x0);

  x0 = mask64(x0 ^ t1);
  x1 = mask64(x1 ^ t2);
  x2 = mask64(x2 ^ t3);
  x3 = mask64(x3 ^ t4);
  x4 = mask64(x4 ^ t0);

  x1 = mask64(x1 ^ x0);
  x0 = mask64(x0 ^ x4);
  x3 = mask64(x3 ^ x2);
  x2 = mask64(~x2);

  // 3) Linear layer.
  const words = [x0, x1, x2, x3, x4];
  for (let i = 0; i < STATE_WORDS; i++) {
    const x = words[i] as bigint;
    const [r1, r2] = ROTATIONS[i] as readonly [number, number];
    state[i] = mask64(x ^ rotr64Big(x, r1) ^ rotr64Big(x, r2));
  }
}

/**
 * Runs one round per constant in `constants`, in order (BigInt version).
 *
 * @param state - Array of five BigInts, modified in place.
 * @param constants - Round constants to use, one per round.
 * @throws RangeError if the state does not have five words.
 */
export function permuteWithConstantsBigInt(state: bigint[], constants: readonly number[]): void {
  if (state.length !== STATE_WORDS) {
    throw new RangeError(`State must have ${STATE_WORDS} words, got ${state.length}`);
  }
  for (const constant of constants) {
    applyRoundBigInt(state, constant);
  }
}

/**
 * The Ascon v1.2 permutation p^r on five BigInt words, applied in place.
 *
 * @param state - Array of five BigInts [x0..x4], each in 0 .. 2^64 - 1.
 * @param rounds - Number of rounds: 6, 8 or 12.
 * @throws RangeError for an unsupported round count or wrong state size.
 */
export function permuteBigInt(state: bigint[], rounds: RoundCount): void {
  assertRoundCount(rounds);
  permuteWithConstantsBigInt(state, constantsForRounds(rounds));
}
