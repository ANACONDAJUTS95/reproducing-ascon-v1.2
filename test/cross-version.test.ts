/**
 * Cross-version tests: Ascon v1.2 vs NIST SP 800-232.
 *
 * These document the (expected) discrepancy between the paper's version
 * and the standardized version, for the reproducibility discussion:
 *   a) the same inputs give different ciphertexts AND tags;
 *   b) a ciphertext from one version never decrypts under the other;
 *   c) the two hash functions differ, even for the empty message;
 *   d) both versions share ONE permutation, which still passes the
 *      Milestone 1 self-test.
 */

import { describe, it, expect } from "vitest";
import { encrypt, decrypt, encryptWithPermutation } from "../src/aead.js";
import { asconHash, asconHash256, hashWithPermutation } from "../src/hash.js";
import { ASCON_128A_V12, ASCON_AEAD128_SP800_232, ASCON_HASH_V12, ASCON_HASH256_SP800_232 } from "../src/variants.js";
import { permute } from "../src/permutation.js";
import { stateFromHex, stateToHex, bytesToHex } from "../src/hex.js";
import type { PermutationFn } from "../src/aead.js";
import { createRng, randomBytes, sequentialBytes } from "./helpers/util.js";

const V12 = ASCON_128A_V12;
const SP = ASCON_AEAD128_SP800_232;

/** Seeded inputs with AD and PT lengths 0..64, including the all-empty case. */
const rng = createRng(0xc055);
const INPUTS = [
  { index: 0, key: sequentialBytes(16), nonce: sequentialBytes(16), ad: new Uint8Array(0), plaintext: new Uint8Array(0) },
  ...Array.from({ length: 50 }, (_, i) => ({
    index: i + 1,
    key: randomBytes(rng, 16),
    nonce: randomBytes(rng, 16),
    ad: randomBytes(rng, rng() % 65),
    plaintext: randomBytes(rng, rng() % 65),
  })),
];

describe("Cross-version", () => {
  it.each(INPUTS)("(a) input #$index: Ascon-128a v1.2 and Ascon-AEAD128 give different ciphertext and tag", (c) => {
    const a = encrypt(V12, c.key, c.nonce, c.ad, c.plaintext);
    const b = encrypt(SP, c.key, c.nonce, c.ad, c.plaintext);
    expect(a.length).toBe(b.length); // same rate, same lengths
    const tagStart = c.plaintext.length;
    expect(bytesToHex(a.subarray(tagStart))).not.toBe(bytesToHex(b.subarray(tagStart)));
    if (c.plaintext.length > 0) {
      expect(bytesToHex(a.subarray(0, tagStart))).not.toBe(bytesToHex(b.subarray(0, tagStart)));
    }
  });

  it.each(INPUTS)("(b) input #$index: a ciphertext never decrypts under the other version", (c) => {
    const fromV12 = encrypt(V12, c.key, c.nonce, c.ad, c.plaintext);
    const fromSp = encrypt(SP, c.key, c.nonce, c.ad, c.plaintext);
    expect(decrypt(SP, c.key, c.nonce, c.ad, fromV12)).toBeNull();
    expect(decrypt(V12, c.key, c.nonce, c.ad, fromSp)).toBeNull();
    // ...while each version still opens its own ciphertext.
    expect(decrypt(V12, c.key, c.nonce, c.ad, fromV12)).toEqual(c.plaintext);
    expect(decrypt(SP, c.key, c.nonce, c.ad, fromSp)).toEqual(c.plaintext);
  });

  it("(c) Ascon-Hash (v1.2) and Ascon-Hash256 differ for the empty message (and others)", () => {
    expect(bytesToHex(asconHash(new Uint8Array(0)))).toBe(
      "7346BC14F036E87AE03D0997913088F5F68411434B3CF8B54FA796A80D251F91",
    );
    expect(bytesToHex(asconHash256(new Uint8Array(0)))).toBe(
      "0B3BE5850F2F6B98CAF29F8FDEA89B64A1FA70AA249B8F839BD53BAA304D92B2",
    );
    for (let length = 0; length <= 32; length++) {
      const message = sequentialBytes(length);
      expect(bytesToHex(asconHash(message))).not.toBe(bytesToHex(asconHash256(message)));
    }
  });

  it("(d) one shared permutation: Milestone 1 self-test still holds, and both versions call the same function", () => {
    // Milestone 1 self-test, run directly.
    const state = stateFromHex(["00400c0000000100", "0000000000000000", "0000000000000000", "0000000000000000", "0000000000000000"]);
    permute(state, 12);
    expect(stateToHex(state)).toEqual([
      "ee9398aadb67f03d",
      "8bb21831c60f1002",
      "b48a92db98d5da62",
      "43189921b8f8e3e8",
      "348fa5c9d525e140",
    ]);

    // Passing permute() explicitly gives the same results as the default
    // for BOTH versions, i.e. neither version uses a different permutation.
    const key = sequentialBytes(16);
    const nonce = sequentialBytes(16);
    const ad = sequentialBytes(20);
    const pt = sequentialBytes(37);
    for (const variant of [V12, SP]) {
      expect(encryptWithPermutation(variant, key, nonce, ad, pt, permute)).toEqual(encrypt(variant, key, nonce, ad, pt));
    }
    expect(hashWithPermutation(ASCON_HASH_V12, pt, permute)).toEqual(asconHash(pt));
    expect(hashWithPermutation(ASCON_HASH256_SP800_232, pt, permute)).toEqual(asconHash256(pt));
  });

  it("(d) the v1.2 hash starts from exactly the Milestone 1 self-test state", () => {
    let firstState: string[] | null = null;
    const capture: PermutationFn = (s, rounds) => {
      permute(s, rounds);
      firstState ??= stateToHex(s);
    };
    hashWithPermutation(ASCON_HASH_V12, new Uint8Array(0), capture);
    expect(firstState![0]).toBe("ee9398aadb67f03d");
  });
});
