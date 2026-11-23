/**
 * Ascon v1.2 permutation p^r — main implementation (32-bit halves).
 *
 * Written from the specification in: C. Dobraunig, M. Eichlseder,
 * F. Mendel, M. Schläffer, "Ascon v1.2: Lightweight Authenticated
 * Encryption and Hashing", Journal of Cryptology 34(3), 2021.
 *
 * ---------------------------------------------------------------------
 * SECURITY NOTE: JavaScript engines cannot guarantee constant-time
 * execution (JIT compilation, garbage collection and number
 * representation changes can all make timing depend on the data).
 * This code is for correctness checking and benchmarking ONLY.
 * Do not use it to protect real secrets.
 * ---------------------------------------------------------------------
 *
 * WHY 32-BIT HALVES?
 * Ascon works on 64-bit words, but JavaScript's bitwise operators
 * (&, |, ^, ~, <<, >>>) only work on 32-bit integers. A JS `number`
 * cannot hold a full 64-bit integer exactly either. BigInt can, but it
 * is slow. So we store each 64-bit word as two 32-bit numbers:
 *
 *   hi = upper 32 bits, lo = lower 32 bits
 *
 * State layout in a Uint32Array(10):
 *
 *   index:  0      1      2      3      4      5      6      7      8      9
 *   value:  x0.hi  x0.lo  x1.hi  x1.lo  x2.hi  x2.lo  x3.hi  x3.lo  x4.hi  x4.lo
 *
 * A Uint32Array automatically stores every value as an unsigned 32-bit
 * integer, which keeps the halves in the right range.
 *
 * WHY `>>> 0`?
 * In JavaScript, `a ^ b`, `~a`, `a << n`, etc. return a SIGNED 32-bit
 * result (e.g. ~0 === -1). Writing `x >>> 0` reinterprets those same 32
 * bits as an UNSIGNED number (e.g. (~0) >>> 0 === 4294967295). The bits
 * do not change, only how JS displays them, but keeping everything
 * unsigned makes values easy to compare and print.
 */

import { STATE_WORDS, ROTATIONS, constantsForRounds, assertRoundCount, type RoundCount } from "./constants.js";

/** Number of 32-bit slots in the state: 5 words x 2 halves. */
export const STATE_LENGTH = STATE_WORDS * 2;

/** Which half of each 64-bit word to work on: 0 = hi, 1 = lo. */
type Half = 0 | 1;

/**
 * Creates a fresh all-zero Ascon state.
 *
 * @returns A new Uint32Array(10), all zeros.
 */
export function createState(): Uint32Array {
  return new Uint32Array(STATE_LENGTH);
}

/**
 * Rotates a 64-bit word to the right by `n` bits, using 32-bit halves.
 *
 * "Rotate right" means: bits that fall off the right end re-enter on the
 * left end. Nothing is lost (unlike a plain shift).
 *
 * Because the word is split in two, bits have to move ACROSS the halves:
 *
 * - If n < 32, each half keeps its own upper bits (shifted right by n)
 *   and receives the n lowest bits of the OTHER half at its top.
 * - If n > 32, the halves effectively swap places first (a rotation by
 *   32 is a swap), and then we rotate by the remaining m = n - 32 bits.
 *
 * Ascon never rotates by 0 or 32, so those cases are rejected. (They
 * would also break the formulas: `x << 32` in JS is the same as `x << 0`.)
 *
 * @param hi - Upper 32 bits of the word.
 * @param lo - Lower 32 bits of the word.
 * @param n - Rotation amount, 0 < n < 64 and n !== 32.
 * @returns The rotated word as a pair [newHi, newLo] of unsigned 32-bit numbers.
 * @throws RangeError for an unsupported rotation amount.
 */
export function rotr64(hi: number, lo: number, n: number): [number, number] {
  if (!Number.isInteger(n) || n <= 0 || n >= 64 || n === 32) {
    throw new RangeError(`rotr64 supports 0 < n < 64 with n !== 32, got ${n}`);
  }

  if (n < 32) {
    const newHi = ((hi >>> n) | (lo << (32 - n))) >>> 0;
    const newLo = ((lo >>> n) | (hi << (32 - n))) >>> 0;
    return [newHi, newLo];
  }

  const m = n - 32;
  const newHi = ((lo >>> m) | (hi << (32 - m))) >>> 0;
  const newLo = ((hi >>> m) | (lo << (32 - m))) >>> 0;
  return [newHi, newLo];
}

/**
 * Step 1 of a round: constant addition.
 *
 * XORs the round constant into word x2. The constant is at most 0xff
 * (8 bits), so it only ever touches the lowest byte of x2. That byte
 * lives in the LOW half of x2, which is index 5 of the state.
 *
 * @param state - The state to modify in place.
 * @param constant - The round constant (0 .. 0xff).
 */
function addRoundConstant(state: Uint32Array, constant: number): void {
  const x2LoIndex = 5;
  state[x2LoIndex] = ((state[x2LoIndex] as number) ^ constant) >>> 0;
}

/**
 * Step 2 of a round: the S-box ("substitution") layer, on ONE half.
 *
 * WHAT IS AN S-BOX? It is a small lookup table that scrambles 5 input
 * bits into 5 output bits in a non-linear way. Non-linearity is what makes
 * the cipher hard to "solve" with algebra.
 *
 * WHAT DOES "BITSLICED" MEAN? Picture the state as a grid of 5 rows
 * (x0..x4) and 64 columns. Each COLUMN holds 5 bits: one from each word.
 * The S-box must be applied to every column. Instead of looping over 64
 * columns and doing 64 table lookups, we write the S-box as a sequence of
 * AND / XOR / NOT operations on whole words. Since bitwise operators act
 * on every bit position independently, one word-wide operation processes
 * all columns at once, in parallel. That is "bitslicing". It is fast, and
 * it avoids table lookups (which can leak timing on real hardware).
 *
 * WHY CAN WE DO THE HALVES SEPARATELY? Bitwise operators never move bits
 * between positions. Column 40 only ever interacts with column 40. So
 * running the S-box on all the hi halves, and then on all the lo halves,
 * gives exactly the same result as running it on the full 64-bit words.
 *
 * The sequence of operations below is the one given in the specification.
 *
 * @param state - The state to modify in place.
 * @param half - 0 to process the hi halves, 1 to process the lo halves.
 */
function substitutionLayerHalf(state: Uint32Array, half: Half): void {
  // Load the chosen half of each word. Word i sits at index 2*i + half.
  let x0 = state[0 + half] as number;
  let x1 = state[2 + half] as number;
  let x2 = state[4 + half] as number;
  let x3 = state[6 + half] as number;
  let x4 = state[8 + half] as number;

  // Input mixing: a few XORs before the non-linear core.
  x0 ^= x4;
  x4 ^= x3;
  x2 ^= x1;

  // Non-linear core (the "chi" step, as in SHA-3/Keccak):
  // each t_i = (NOT x_i) AND x_(i+1), wrapping around from x4 to x0.
  // AND is the only non-linear operation in the whole permutation.
  const t0 = ~x0 & x1;
  const t1 = ~x1 & x2;
  const t2 = ~x2 & x3;
  const t3 = ~x3 & x4;
  const t4 = ~x4 & x0;

  // Each word absorbs the t of its right-hand neighbour.
  x0 ^= t1;
  x1 ^= t2;
  x2 ^= t3;
  x3 ^= t4;
  x4 ^= t0;

  // Output mixing, and finally invert x2.
  x1 ^= x0;
  x0 ^= x4;
  x3 ^= x2;
  x2 = ~x2;

  // Store back. `>>> 0` turns the signed JS results into unsigned
  // 32-bit values (the Uint32Array would also do this on its own).
  state[0 + half] = x0 >>> 0;
  state[2 + half] = x1 >>> 0;
  state[4 + half] = x2 >>> 0;
  state[6 + half] = x3 >>> 0;
  state[8 + half] = x4 >>> 0;
}

/**
 * Step 3 of a round: the linear ("diffusion") layer.
 *
 * The S-box only mixes bits WITHIN a column. The linear layer mixes bits
 * WITHIN each word (ACROSS columns), so that a change in one bit spreads
 * to many positions. For each word xi with rotation amounts [r1, r2]:
 *
 *   xi = xi XOR (xi rotated right by r1) XOR (xi rotated right by r2)
 *
 * Each word uses different amounts so that the five words diffuse
 * differently. Both rotations read the ORIGINAL value of xi.
 *
 * @param state - The state to modify in place.
 */
function linearLayer(state: Uint32Array): void {
  for (let i = 0; i < STATE_WORDS; i++) {
    const hiIndex = 2 * i;
    const loIndex = 2 * i + 1;
    const hi = state[hiIndex] as number;
    const lo = state[loIndex] as number;
    const [r1, r2] = ROTATIONS[i] as readonly [number, number];

    const [hiA, loA] = rotr64(hi, lo, r1);
    const [hiB, loB] = rotr64(hi, lo, r2);

    state[hiIndex] = (hi ^ hiA ^ hiB) >>> 0;
    state[loIndex] = (lo ^ loA ^ loB) >>> 0;
  }
}

/**
 * Applies ONE round of the Ascon permutation with a given round constant.
 *
 * A round = constant addition, then S-box layer, then linear layer.
 *
 * @param state - The state to modify in place (Uint32Array(10)).
 * @param constant - The round constant for this round (0 .. 0xff).
 */
export function applyRound(state: Uint32Array, constant: number): void {
  addRoundConstant(state, constant);
  substitutionLayerHalf(state, 0); // hi halves
  substitutionLayerHalf(state, 1); // lo halves
  linearLayer(state);
}

/**
 * Runs one round per constant in `constants`, in order.
 *
 * This is the general building block behind `permute`. It is exported so
 * tests can run an arbitrary list of rounds, e.g. "the first 4 rounds of
 * p^12", and check that it composes with p^8 to give p^12.
 *
 * @param state - The state to modify in place (Uint32Array(10)).
 * @param constants - Round constants to use, one per round.
 * @throws RangeError if the state has the wrong length or a constant is not 8-bit.
 */
export function permuteWithConstants(state: Uint32Array, constants: readonly number[]): void {
  assertState(state);
  for (const constant of constants) {
    if (!Number.isInteger(constant) || constant < 0 || constant > 0xff) {
      throw new RangeError(`Round constant must be an integer in 0..0xff, got ${constant}`);
    }
    applyRound(state, constant);
  }
}

/**
 * The Ascon v1.2 permutation p^r, applied in place.
 *
 * Uses the LAST `rounds` constants of the 12-constant list, as the
 * specification requires.
 *
 * @param state - The state to modify in place (Uint32Array(10), see file header for layout).
 * @param rounds - Number of rounds: 6, 8 or 12.
 * @throws RangeError for a wrong state length or an unsupported round count.
 */
export function permute(state: Uint32Array, rounds: RoundCount): void {
  assertRoundCount(rounds);
  permuteWithConstants(state, constantsForRounds(rounds));
}

/**
 * Checks that a value is a Uint32Array of the right length for a state.
 *
 * @param state - The value to check.
 * @throws RangeError if it is not a Uint32Array(10).
 */
function assertState(state: Uint32Array): void {
  if (!(state instanceof Uint32Array) || state.length !== STATE_LENGTH) {
    throw new RangeError(`State must be a Uint32Array of length ${STATE_LENGTH}`);
  }
}

export { stateFromHex, stateToHex } from "./hex.js";
