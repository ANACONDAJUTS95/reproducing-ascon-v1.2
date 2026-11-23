/**
 * Extra tests for Ascon-Hash (v1.2), beyond the official KATs.
 */

import { describe, it, expect } from "vitest";
import { asconHash, hashWithPermutation } from "../src/hash.js";
import { ASCON_HASH_V12 } from "../src/variants.js";
import { stateToHex } from "../src/hex.js";
import { permute } from "../src/permutation.js";
import type { PermutationFn } from "../src/aead.js";
import { createCountingPermutation, sequentialBytes, createRng, randomBytes } from "./helpers/util.js";

describe("Hash", () => {
  it("initial state (after the first p^12) equals the Milestone 1 self-test output", () => {
    let firstState: string[] | null = null;
    const capture: PermutationFn = (state, rounds) => {
      permute(state, rounds);
      if (firstState === null) {
        firstState = stateToHex(state);
      }
    };
    hashWithPermutation(ASCON_HASH_V12, new Uint8Array(0), capture);
    expect(firstState).toEqual([
      "ee9398aadb67f03d",
      "8bb21831c60f1002",
      "b48a92db98d5da62",
      "43189921b8f8e3e8",
      "348fa5c9d525e140",
    ]);
  });

  it("always returns 32 bytes and does not modify the message", () => {
    const rng = createRng(0x4a54);
    for (let length = 0; length < 70; length++) {
      const message = randomBytes(rng, length);
      const copy = message.slice();
      expect(asconHash(message).length).toBe(32);
      expect(message).toEqual(copy);
    }
  });

  it("non-Uint8Array input throws TypeError", () => {
    expect(() => asconHash("abc" as unknown as Uint8Array)).toThrow(TypeError);
  });
});

describe("Call count Ascon-Hash", () => {
  // 1 (initial state) + (blocks - 1) (between blocks) + 4 (squeeze 32 bytes, 8 at a time)
  // = blocks + 4, where blocks = floor(length / 8) + 1 because padding always adds a byte.
  it("message lengths 0..40: p^12 calls = padded blocks + 4, no other round counts", () => {
    for (let length = 0; length <= 40; length++) {
      const counter = createCountingPermutation();
      hashWithPermutation(ASCON_HASH_V12, sequentialBytes(length), counter.permutation);
      const blocks = Math.floor(length / 8) + 1;
      expect(counter.calls.get(12), `length ${length}`).toBe(blocks + 4);
      expect([...counter.calls.keys()]).toEqual([12]);
    }
  });
});
