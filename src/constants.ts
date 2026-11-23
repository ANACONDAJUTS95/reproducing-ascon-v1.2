/**
 * Constants for the Ascon v1.2 permutation p^r.
 *
 * Source: C. Dobraunig, M. Eichlseder, F. Mendel, M. Schläffer,
 * "Ascon v1.2: Lightweight Authenticated Encryption and Hashing",
 * Journal of Cryptology 34(3), 2021.
 *
 * Everything in this file is plain data copied from the specification,
 * so that the two implementations (Uint32 and BigInt) share one source
 * of truth for the "magic numbers".
 */

/**
 * Number of 64-bit words in the Ascon state (x0, x1, x2, x3, x4).
 * 5 words x 64 bits = 320 bits in total.
 */
export const STATE_WORDS = 5;

/**
 * Maximum number of rounds the permutation supports.
 * Ascon uses p^12 (initialization / finalization), p^8 and p^6.
 */
export const MAX_ROUNDS = 12;

/**
 * The round counts Ascon v1.2 actually uses.
 * - 12 rounds: "p^a", used at the start and end of AEAD and for hashing.
 * - 8 rounds:  "p^b" for Ascon-128a (processes data faster).
 * - 6 rounds:  "p^b" for Ascon-128.
 */
export type RoundCount = 6 | 8 | 12;

/**
 * All 12 round constants, in the order they are used by p^12.
 *
 * A round constant is a small number XOR-ed into word x2 at the start of
 * each round. Its only job is to make every round slightly different, so
 * an attacker cannot exploit the fact that all rounds look identical
 * (so-called "slide" or symmetry attacks).
 *
 * Pattern (just for curiosity): the high nibble counts down 0xf, 0xe, ...
 * and the low nibble counts up 0x0, 0x1, ...
 */
export const ROUND_CONSTANTS: readonly number[] = Object.freeze([
  0xf0, 0xe1, 0xd2, 0xc3, 0xb4, 0xa5, 0x96, 0x87, 0x78, 0x69, 0x5a, 0x4b,
]);

/**
 * Rotation amounts for the linear layer, one pair per state word.
 *
 * In the linear layer, word xi is updated as:
 *   xi ^= (xi >>> r1) ^ (xi >>> r2)
 * where ">>>" means "rotate right on 64 bits" and [r1, r2] = ROTATIONS[i].
 *
 * Index 0 belongs to x0, index 1 to x1, and so on.
 */
export const ROTATIONS: readonly (readonly [number, number])[] = Object.freeze([
  Object.freeze([19, 28] as const), // x0
  Object.freeze([61, 39] as const), // x1
  Object.freeze([1, 6] as const), // x2
  Object.freeze([10, 17] as const), // x3
  Object.freeze([7, 41] as const), // x4
]);

/**
 * Returns the round constants used by p^r.
 *
 * The specification says: for r rounds, use the LAST r constants of the
 * 12-constant list. So p^6 starts at 0x96, p^8 starts at 0xb4, and p^12
 * uses all of them. This means p^12 is exactly "4 extra rounds, then p^8"
 * (a fact the tests check).
 *
 * @param rounds - How many rounds the permutation will run (6, 8 or 12).
 * @returns A new array containing the constants in the order they are used.
 * @throws RangeError if `rounds` is not 6, 8 or 12.
 */
export function constantsForRounds(rounds: RoundCount): number[] {
  assertRoundCount(rounds);
  const firstIndex = MAX_ROUNDS - rounds;
  return ROUND_CONSTANTS.slice(firstIndex);
}

/**
 * Checks at runtime that a round count is one Ascon v1.2 actually uses.
 *
 * TypeScript already restricts the type to 6 | 8 | 12, but plain
 * JavaScript callers (or `as any` casts) could still pass anything,
 * so we double-check.
 *
 * @param rounds - The value to check.
 * @throws RangeError if `rounds` is not 6, 8 or 12.
 */
export function assertRoundCount(rounds: number): asserts rounds is RoundCount {
  if (rounds !== 6 && rounds !== 8 && rounds !== 12) {
    throw new RangeError(`Ascon v1.2 uses 6, 8 or 12 rounds, got ${String(rounds)}`);
  }
}
