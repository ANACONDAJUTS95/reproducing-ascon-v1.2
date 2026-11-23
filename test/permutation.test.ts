/**
 * Tests for the Ascon v1.2 permutation.
 *
 * Strategy:
 *  1-2. Known-answer test from the paper, for both implementations.
 *  3.   Differential testing: the fast Uint32 version and the simple BigInt
 *       version must agree on many random inputs.
 *  4.   The 64-bit rotation built from two 32-bit halves is the trickiest
 *       piece, so it is unit-tested on its own for every amount Ascon uses.
 *  5.   Round-count semantics: p^6 / p^8 use the LAST constants, so p^12 is
 *       "4 extra rounds followed by p^8".
 */

import { describe, it, expect } from "vitest";
import { ROUND_CONSTANTS, ROTATIONS, constantsForRounds, type RoundCount } from "../src/constants.js";
import { permute, permuteWithConstants, rotr64, createState } from "../src/permutation.js";
import { permuteBigInt, permuteWithConstantsBigInt, rotr64Big } from "../src/permutation.bigint.js";
import {
  stateFromHex,
  stateToHex,
  parseWordHex,
  formatWordHex,
  bigintFromHex,
  bigintToHex,
  stateToBigInts,
  stateFromBigInts,
} from "../src/hex.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

/** Ascon-Hash IV in x0, followed by 256 zero bits (x1..x4 = 0). */
const PAPER_INPUT: readonly string[] = [
  "00400c0000000100",
  "0000000000000000",
  "0000000000000000",
  "0000000000000000",
  "0000000000000000",
];

/** p^12 of PAPER_INPUT, as given in the paper (Ascon-Hash initial state). */
const PAPER_EXPECTED: readonly string[] = [
  "ee9398aadb67f03d",
  "8bb21831c60f1002",
  "b48a92db98d5da62",
  "43189921b8f8e3e8",
  "348fa5c9d525e140",
];

const ROUND_COUNTS: readonly RoundCount[] = [6, 8, 12];

/**
 * Small seeded pseudo-random generator (mulberry32).
 *
 * We use a FIXED seed instead of Math.random() so the "random" tests are
 * reproducible: every run checks exactly the same inputs, which matters for
 * a reproduction study. This is NOT a cryptographic random generator; it is
 * only used to pick test inputs.
 *
 * @param seed - Any 32-bit integer.
 * @returns A function returning a new unsigned 32-bit number per call.
 */
function createRng(seed: number): () => number {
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
 * Builds a random 320-bit state (ten random 32-bit halves).
 *
 * @param rng - Generator from createRng.
 * @returns A new Uint32Array(10) filled with random values.
 */
function randomState(rng: () => number): Uint32Array {
  const state = createState();
  for (let i = 0; i < state.length; i++) {
    state[i] = rng();
  }
  return state;
}

// ---------------------------------------------------------------------------
// 1 & 2. Paper self-test
// ---------------------------------------------------------------------------

describe("paper self-test: p^12(Ascon-Hash IV || 0^256)", () => {
  it("Uint32 hi/lo implementation matches the paper", () => {
    const state = stateFromHex(PAPER_INPUT);
    permute(state, 12);
    expect(stateToHex(state)).toEqual(PAPER_EXPECTED);
  });

  it("BigInt reference implementation matches the paper", () => {
    const state = PAPER_INPUT.map((hex) => bigintFromHex(hex));
    permuteBigInt(state, 12);
    expect(state.map((word) => bigintToHex(word))).toEqual(PAPER_EXPECTED);
  });
});

// ---------------------------------------------------------------------------
// 3. Cross-check on random states
// ---------------------------------------------------------------------------

describe("cross-check: Uint32 vs BigInt on 1,000 random states", () => {
  for (const rounds of ROUND_COUNTS) {
    it(`p^${rounds}: both implementations agree`, () => {
      const rng = createRng(0x5eed0000 + rounds);
      let compared = 0;

      for (let n = 0; n < 1000; n++) {
        const fastState = randomState(rng);
        const refState = stateToBigInts(fastState);
        const inputHex = stateToHex(fastState);

        permute(fastState, rounds);
        permuteBigInt(refState, rounds);

        const fastHex = stateToHex(fastState);
        const refHex = refState.map((word) => bigintToHex(word));
        // On failure, the message shows which input broke it.
        expect(fastHex, `mismatch for input #${n}: ${inputHex.join(" ")}`).toEqual(refHex);
        compared++;
      }

      expect(compared).toBe(1000);
    });
  }
});

// ---------------------------------------------------------------------------
// 4. rotr64 unit tests
// ---------------------------------------------------------------------------

describe("rotr64 (32-bit halves) vs BigInt rotate", () => {
  const USED_AMOUNTS = [1, 6, 7, 10, 17, 19, 28, 39, 41, 61];

  it("the amounts tested here are exactly the ones in ROTATIONS", () => {
    const fromConstants = ROTATIONS.flat().slice().sort((a, b) => a - b);
    expect(fromConstants).toEqual(USED_AMOUNTS);
  });

  it("BigInt rotate itself behaves as expected on hand-checked values", () => {
    expect(bigintToHex(rotr64Big(1n, 1))).toBe("8000000000000000");
    expect(bigintToHex(rotr64Big(1n, 61))).toBe("0000000000000008");
    // 28 bits = 7 hex digits: the last 7 digits move to the front.
    expect(bigintToHex(rotr64Big(0x0123456789abcdefn, 28))).toBe("9abcdef012345678");
  });

  const FIXED_WORDS = [
    "0000000000000000",
    "0000000000000001",
    "8000000000000000",
    "00000000ffffffff",
    "ffffffff00000000",
    "ffffffffffffffff",
    "0123456789abcdef",
    "fedcba9876543210",
    "00400c0000000100",
  ];

  for (const n of USED_AMOUNTS) {
    it(`rotate right by ${n}`, () => {
      const rng = createRng(0xa11ce + n);
      const words = [...FIXED_WORDS];
      for (let k = 0; k < 200; k++) {
        words.push(formatWordHex(rng(), rng()));
      }

      for (const hex of words) {
        const [hi, lo] = parseWordHex(hex);
        const [newHi, newLo] = rotr64(hi, lo, n);
        const expected = bigintToHex(rotr64Big(bigintFromHex(hex), n));
        expect(formatWordHex(newHi, newLo), `rotr64(${hex}, ${n})`).toBe(expected);
      }
    });
  }

  it("rejects rotation amounts Ascon never uses (0, 32, 64)", () => {
    expect(() => rotr64(1, 2, 0)).toThrow(RangeError);
    expect(() => rotr64(1, 2, 32)).toThrow(RangeError);
    expect(() => rotr64(1, 2, 64)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// 5. Round-count semantics
// ---------------------------------------------------------------------------

describe("round counts use the LAST r constants", () => {
  it("constantsForRounds returns the last 6 / 8 / 12 constants", () => {
    expect(constantsForRounds(6)).toEqual([0x96, 0x87, 0x78, 0x69, 0x5a, 0x4b]);
    expect(constantsForRounds(8)).toEqual([0xb4, 0xa5, 0x96, 0x87, 0x78, 0x69, 0x5a, 0x4b]);
    expect(constantsForRounds(12)).toEqual([...ROUND_CONSTANTS]);
  });

  it("p^6 and p^8 equal running exactly the last 6 / 8 constants", () => {
    const rng = createRng(0xc0ffee);
    for (let n = 0; n < 50; n++) {
      const input = randomState(rng);

      const viaP6 = input.slice();
      permute(viaP6, 6);
      const viaLast6 = input.slice();
      permuteWithConstants(viaLast6, ROUND_CONSTANTS.slice(6));
      expect(stateToHex(viaP6)).toEqual(stateToHex(viaLast6));

      const viaP8 = input.slice();
      permute(viaP8, 8);
      const viaLast8 = input.slice();
      permuteWithConstants(viaLast8, ROUND_CONSTANTS.slice(4));
      expect(stateToHex(viaP8)).toEqual(stateToHex(viaLast8));
    }
  });

  it("p^12 equals the first 4 constants' rounds followed by p^8 (Uint32)", () => {
    const rng = createRng(0xbadc0de);
    const inputs = [stateFromHex(PAPER_INPUT), ...Array.from({ length: 50 }, () => randomState(rng))];

    for (const input of inputs) {
      const full = input.slice();
      permute(full, 12);

      const split = input.slice();
      permuteWithConstants(split, ROUND_CONSTANTS.slice(0, 4));
      permute(split, 8);

      expect(stateToHex(split)).toEqual(stateToHex(full));
    }
  });

  it("p^12 equals the first 4 constants' rounds followed by p^8 (BigInt)", () => {
    const state = PAPER_INPUT.map((hex) => bigintFromHex(hex));
    permuteWithConstantsBigInt(state, ROUND_CONSTANTS.slice(0, 4));
    permuteBigInt(state, 8);
    expect(state.map((word) => bigintToHex(word))).toEqual(PAPER_EXPECTED);
  });

  it("p^12 also equals the first 6 constants' rounds followed by p^6", () => {
    const state = stateFromHex(PAPER_INPUT);
    permuteWithConstants(state, ROUND_CONSTANTS.slice(0, 6));
    permute(state, 6);
    expect(stateToHex(state)).toEqual(PAPER_EXPECTED);
  });

  it("using the FIRST 6 constants instead of the last 6 gives a different result", () => {
    // Guards against a bug where p^6 accidentally uses constants 0xf0..0xa5.
    const correct = stateFromHex(PAPER_INPUT);
    permute(correct, 6);
    const wrong = stateFromHex(PAPER_INPUT);
    permuteWithConstants(wrong, ROUND_CONSTANTS.slice(0, 6));
    expect(stateToHex(wrong)).not.toEqual(stateToHex(correct));
  });

  it("rejects unsupported round counts", () => {
    const state = createState();
    expect(() => permute(state, 7 as RoundCount)).toThrow(RangeError);
    expect(() => permuteBigInt([0n, 0n, 0n, 0n, 0n], 10 as RoundCount)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// Hex helpers
// ---------------------------------------------------------------------------

describe("hex helpers", () => {
  it("parse/format a word round-trips and keeps leading zeros", () => {
    expect(parseWordHex("00400c0000000100")).toEqual([0x00400c00, 0x00000100]);
    expect(formatWordHex(0x00400c00, 0x00000100)).toBe("00400c0000000100");
  });

  it("state <-> hex <-> BigInt conversions round-trip", () => {
    const state = stateFromHex(PAPER_EXPECTED);
    expect(stateToHex(state)).toEqual(PAPER_EXPECTED);
    expect(stateToHex(stateFromBigInts(stateToBigInts(state)))).toEqual(PAPER_EXPECTED);
  });

  it("rejects malformed hex", () => {
    expect(() => parseWordHex("0")).toThrow(TypeError);
    expect(() => parseWordHex("0x00400c00000001")).toThrow(TypeError);
    expect(() => stateFromHex(["0000000000000000"])).toThrow(RangeError);
  });
});
