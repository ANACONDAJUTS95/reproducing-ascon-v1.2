/**
 * Ascon permutation p^r, TUNED version (same results as permutation.ts).
 *
 * Written from the specification (Ascon v1.2, J. Cryptology 2021, Section 2;
 * the permutation is unchanged in NIST SP 800-232), like the readable
 * version in permutation.ts, but arranged so that V8 can compile it into
 * tight machine code:
 *
 *   - The ten 32-bit state halves are loaded into local variables ONCE,
 *     all rounds run on those locals (which V8 keeps in CPU registers), and
 *     the result is stored back ONCE.
 *   - ZERO allocations per call: no arrays, objects, closures or BigInts are
 *     created. (The readable version returns a new [hi, lo] array from every
 *     rotation, 120 per p^12, and reads rotation amounts from frozen tuples,
 *     which V8 handles slowly; see reports/perf-diagnosis.md.)
 *   - Every 64-bit rotation is written inline with its two 32-bit shift
 *     amounts already worked out (see the table below).
 *   - Round constants are computed as plain numbers from their pattern.
 *
 * Interface and state layout are IDENTICAL to permutation.ts:
 *   state = Uint32Array(10) = [x0.hi, x0.lo, x1.hi, x1.lo, ..., x4.hi, x4.lo],
 *   modified in place; rounds = 6, 8 or 12. It can therefore be injected
 *   anywhere a PermutationFn is accepted (encryptWithPermutation, ...).
 *
 * ---------------------------------------------------------------------
 * SECURITY NOTE: this is JavaScript, so constant-time execution is NOT
 * guaranteed (JIT compilation, garbage collection and number
 * representation are outside our control). For correctness checking and
 * benchmarking only; do not use it to protect real secrets.
 * ---------------------------------------------------------------------
 *
 * HOW A 64-BIT ROTATION BECOMES 32-BIT SHIFTS (rotate right by n):
 *   n < 32:  hi' = (hi >>> n) | (lo << (32 - n));   lo' = (lo >>> n) | (hi << (32 - n))
 *   n > 32:  m = n - 32 (the halves swap roles)
 *            hi' = (lo >>> m) | (hi << (32 - m));   lo' = (hi >>> m) | (lo << (32 - m))
 *
 *   word | rotations | shifts used below (">>>" amount, "<<" amount)
 *   x0   | 19, 28    | 19/13 and 28/4
 *   x1   | 61, 39    | 61 -> m=29: 29/3 (swapped);   39 -> m=7: 7/25 (swapped)
 *   x2   | 1, 6      | 1/31 and 6/26
 *   x3   | 10, 17    | 10/22 and 17/15
 *   x4   | 7, 41     | 7/25 and 41 -> m=9: 9/23 (swapped)
 *
 * ROUND CONSTANTS: the 12 constants 0xf0, 0xe1, 0xd2, ..., 0x4b follow the
 * pattern  c_i = ((15 - i) << 4) | i  for i = 0..11 (high nibble counts
 * down from f, low nibble counts up from 0). p^r uses the LAST r of them,
 * i.e. i = 12 - r, ..., 11. A test checks this formula against
 * ROUND_CONSTANTS in constants.ts.
 *
 * Inside the loop the values are signed 32-bit integers (JavaScript's
 * bitwise operators work that way); storing into the Uint32Array at the end
 * reinterprets the same 32 bits as unsigned, so the result is identical.
 */

import type { RoundCount } from "./constants.js";

/**
 * Applies the Ascon permutation p^rounds to the state, in place.
 *
 * Same behaviour as `permute` in permutation.ts, with no allocations.
 *
 * @param state - Uint32Array(10) in [x0.hi, x0.lo, ..., x4.hi, x4.lo] layout.
 * @param rounds - Number of rounds: 6, 8 or 12.
 * @throws RangeError for a wrong state length or an unsupported round count.
 */
export function permuteTuned(state: Uint32Array, rounds: RoundCount): void {
  if (!(state instanceof Uint32Array) || state.length !== 10) {
    throw new RangeError("State must be a Uint32Array of length 10");
  }
  if (rounds !== 6 && rounds !== 8 && rounds !== 12) {
    throw new RangeError(`Ascon uses 6, 8 or 12 rounds, got ${String(rounds)}`);
  }

  // Load all ten halves once.
  let x0h = state[0]! | 0;
  let x0l = state[1]! | 0;
  let x1h = state[2]! | 0;
  let x1l = state[3]! | 0;
  let x2h = state[4]! | 0;
  let x2l = state[5]! | 0;
  let x3h = state[6]! | 0;
  let x3l = state[7]! | 0;
  let x4h = state[8]! | 0;
  let x4l = state[9]! | 0;

  for (let i = 12 - rounds; i < 12; i++) {
    // 1) Constant addition: the constant is 8 bits, so only x2.lo changes.
    x2l ^= ((15 - i) << 4) | i;

    // 2) S-box layer (bitsliced), hi halves...
    x0h ^= x4h;
    x4h ^= x3h;
    x2h ^= x1h;
    let t0 = ~x0h & x1h;
    let t1 = ~x1h & x2h;
    let t2 = ~x2h & x3h;
    let t3 = ~x3h & x4h;
    let t4 = ~x4h & x0h;
    x0h ^= t1;
    x1h ^= t2;
    x2h ^= t3;
    x3h ^= t4;
    x4h ^= t0;
    x1h ^= x0h;
    x0h ^= x4h;
    x3h ^= x2h;
    x2h = ~x2h;

    // ...and the same steps on the lo halves.
    x0l ^= x4l;
    x4l ^= x3l;
    x2l ^= x1l;
    t0 = ~x0l & x1l;
    t1 = ~x1l & x2l;
    t2 = ~x2l & x3l;
    t3 = ~x3l & x4l;
    t4 = ~x4l & x0l;
    x0l ^= t1;
    x1l ^= t2;
    x2l ^= t3;
    x3l ^= t4;
    x4l ^= t0;
    x1l ^= x0l;
    x0l ^= x4l;
    x3l ^= x2l;
    x2l = ~x2l;

    // 3) Linear layer: xi ^= rotr(xi, a) ^ rotr(xi, b). Both rotations
    //    must read the ORIGINAL xi, so each word's new hi and lo are
    //    computed into temporaries first.
    // x0: rotr 19 and rotr 28
    let h = x0h ^ ((x0h >>> 19) | (x0l << 13)) ^ ((x0h >>> 28) | (x0l << 4));
    let l = x0l ^ ((x0l >>> 19) | (x0h << 13)) ^ ((x0l >>> 28) | (x0h << 4));
    x0h = h;
    x0l = l;
    // x1: rotr 61 (= halves swapped, then 29) and rotr 39 (= swapped, then 7)
    h = x1h ^ ((x1l >>> 29) | (x1h << 3)) ^ ((x1l >>> 7) | (x1h << 25));
    l = x1l ^ ((x1h >>> 29) | (x1l << 3)) ^ ((x1h >>> 7) | (x1l << 25));
    x1h = h;
    x1l = l;
    // x2: rotr 1 and rotr 6
    h = x2h ^ ((x2h >>> 1) | (x2l << 31)) ^ ((x2h >>> 6) | (x2l << 26));
    l = x2l ^ ((x2l >>> 1) | (x2h << 31)) ^ ((x2l >>> 6) | (x2h << 26));
    x2h = h;
    x2l = l;
    // x3: rotr 10 and rotr 17
    h = x3h ^ ((x3h >>> 10) | (x3l << 22)) ^ ((x3h >>> 17) | (x3l << 15));
    l = x3l ^ ((x3l >>> 10) | (x3h << 22)) ^ ((x3l >>> 17) | (x3h << 15));
    x3h = h;
    x3l = l;
    // x4: rotr 7 and rotr 41 (= swapped, then 9)
    h = x4h ^ ((x4h >>> 7) | (x4l << 25)) ^ ((x4l >>> 9) | (x4h << 23));
    l = x4l ^ ((x4l >>> 7) | (x4h << 25)) ^ ((x4h >>> 9) | (x4l << 23));
    x4h = h;
    x4l = l;
  }

  // Store back once (the Uint32Array reinterprets the 32 bits as unsigned).
  state[0] = x0h;
  state[1] = x0l;
  state[2] = x1h;
  state[3] = x1l;
  state[4] = x2h;
  state[5] = x2l;
  state[6] = x3h;
  state[7] = x3l;
  state[8] = x4h;
  state[9] = x4l;
}
