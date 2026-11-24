/**
 * Tests for the tuned permutation (src/permutation.tuned.ts).
 *
 *  1. Paper self-test (Milestone 1 vector).
 *  2. Identical output to the readable permutation on 10,000 deterministic
 *     pseudo-random states, for 6, 8 and 12 rounds.
 *  3. ALL five official KAT files pass with the tuned permutation injected
 *     into the (unchanged) mode code: encrypt, decrypt and tag rejection.
 *  4. Planted bug: a copy with ONE wrong rotation amount must fail. The copy
 *     is made in a temporary folder; the real file is never edited.
 */

import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { permuteTuned } from "../src/permutation.tuned.js";
import { permute } from "../src/permutation.js";
import { ROUND_CONSTANTS, type RoundCount } from "../src/constants.js";
import { encryptWithPermutation, decryptWithPermutation, type PermutationFn } from "../src/aead.js";
import { hashWithPermutation } from "../src/hash.js";
import {
  ASCON_128_V12,
  ASCON_128A_V12,
  ASCON_AEAD128_SP800_232,
  ASCON_HASH_V12,
  ASCON_HASH256_SP800_232,
  type AeadVariant,
  type HashVariant,
} from "../src/variants.js";
import { stateFromHex, stateToHex } from "../src/hex.js";
import { REPO_ROOT, KAT_FILES, loadKatFile, katBytes } from "./helpers/kat.js";
import { assertBytesEqual, createRng, flipBit } from "./helpers/util.js";

const SELF_TEST_INPUT = ["00400c0000000100", "0000000000000000", "0000000000000000", "0000000000000000", "0000000000000000"];
const SELF_TEST_OUTPUT = ["ee9398aadb67f03d", "8bb21831c60f1002", "b48a92db98d5da62", "43189921b8f8e3e8", "348fa5c9d525e140"];

/**
 * Runs every record of an AEAD KAT file through encrypt, decrypt and a
 * tampered-tag decrypt with the given permutation.
 *
 * @param variant - AEAD variant.
 * @param path - KAT file path (repo-relative).
 * @param permutation - Permutation to inject.
 * @returns Number of records checked.
 */
function checkAeadKats(variant: AeadVariant, path: string, permutation: PermutationFn): number {
  const records = loadKatFile(path);
  for (const record of records) {
    const key = katBytes(record, "Key");
    const nonce = katBytes(record, "Nonce");
    const ad = katBytes(record, "AD");
    const pt = katBytes(record, "PT");
    const ct = katBytes(record, "CT");
    const label = `${variant.name} Count = ${record.count}`;
    assertBytesEqual(encryptWithPermutation(variant, key, nonce, ad, pt, permutation), ct, `${label} encrypt`);
    const opened = decryptWithPermutation(variant, key, nonce, ad, ct, permutation);
    if (opened === null) {
      throw new Error(`${label} decrypt: tag rejected`);
    }
    assertBytesEqual(opened, pt, `${label} decrypt`);
    // Tag rejection: flip one bit of the tag (the last 16 bytes).
    const tampered = flipBit(ct, pt.length * 8 + (record.count % 128));
    if (decryptWithPermutation(variant, key, nonce, ad, tampered, permutation) !== null) {
      throw new Error(`${label}: tampered tag was accepted`);
    }
  }
  return records.length;
}

/**
 * Runs every record of a hash KAT file with the given permutation.
 *
 * @param variant - Hash variant.
 * @param path - KAT file path (repo-relative).
 * @param permutation - Permutation to inject.
 * @returns Number of records checked.
 */
function checkHashKats(variant: HashVariant, path: string, permutation: PermutationFn): number {
  const records = loadKatFile(path);
  for (const record of records) {
    assertBytesEqual(
      hashWithPermutation(variant, katBytes(record, "Msg"), permutation),
      katBytes(record, "MD"),
      `${variant.name} Count = ${record.count}`,
    );
  }
  return records.length;
}

describe("Tuned permutation", () => {
  it("passes the paper self-test (Milestone 1 vector)", () => {
    const state = stateFromHex(SELF_TEST_INPUT);
    permuteTuned(state, 12);
    expect(stateToHex(state)).toEqual(SELF_TEST_OUTPUT);
  });

  it("round-constant formula ((15 - i) << 4) | i equals ROUND_CONSTANTS", () => {
    expect(Array.from({ length: 12 }, (_, i) => ((15 - i) << 4) | i)).toEqual([...ROUND_CONSTANTS]);
  });

  for (const rounds of [6, 8, 12] as const) {
    it(`matches the readable permutation on 10,000 pseudo-random states, p^${rounds}`, () => {
      const rng = createRng(0x7e57 + rounds);
      for (let n = 0; n < 10_000; n++) {
        const a = new Uint32Array(10);
        for (let i = 0; i < 10; i++) {
          a[i] = rng();
        }
        const b = a.slice();
        permute(a, rounds);
        permuteTuned(b, rounds);
        if (stateToHex(a).join() !== stateToHex(b).join()) {
          throw new Error(`p^${rounds} mismatch at state #${n}: readable ${stateToHex(a).join(" ")} vs tuned ${stateToHex(b).join(" ")}`);
        }
      }
    });
  }

  it("rejects bad state lengths and unsupported round counts", () => {
    expect(() => permuteTuned(new Uint32Array(9), 12)).toThrow(RangeError);
    expect(() => permuteTuned(new Uint32Array(10), 7 as RoundCount)).toThrow(RangeError);
  });
});

describe("KAT with tuned permutation", () => {
  it("Ascon-128 (v1.2): all 1089 records (encrypt, decrypt, tag rejection)", () => {
    expect(checkAeadKats(ASCON_128_V12, KAT_FILES.ascon128, permuteTuned)).toBe(1089);
  });
  it("Ascon-128a (v1.2): all 1089 records (encrypt, decrypt, tag rejection)", () => {
    expect(checkAeadKats(ASCON_128A_V12, KAT_FILES.ascon128a, permuteTuned)).toBe(1089);
  });
  it("Ascon-Hash (v1.2): all 1025 records", () => {
    expect(checkHashKats(ASCON_HASH_V12, KAT_FILES.asconHash, permuteTuned)).toBe(1025);
  });
  it("Ascon-AEAD128 (SP 800-232): all 1089 records (encrypt, decrypt, tag rejection)", () => {
    expect(checkAeadKats(ASCON_AEAD128_SP800_232, KAT_FILES.asconAead128, permuteTuned)).toBe(1089);
  });
  it("Ascon-Hash256 (SP 800-232): all 1025 records", () => {
    expect(checkHashKats(ASCON_HASH256_SP800_232, KAT_FILES.asconHash256, permuteTuned)).toBe(1025);
  });
});

describe("Planted bug in tuned permutation", () => {
  it("a copy with one wrong rotation amount (x0: 19 -> 20) fails the self-test, the cross-check and the KATs", async () => {
    const source = readFileSync(join(REPO_ROOT, "src", "permutation.tuned.ts"), "utf8");
    // rotr 19 is (>>> 19, << 13) on both halves; rotr 20 would be (>>> 20, << 12).
    const mutated = source
      .replace("((x0h >>> 19) | (x0l << 13))", "((x0h >>> 20) | (x0l << 12))")
      .replace("((x0l >>> 19) | (x0h << 13))", "((x0l >>> 20) | (x0h << 12))");
    expect(mutated).not.toBe(source); // the planted bug really was applied
    expect(mutated.split(">>> 20").length - 1).toBe(2);

    const dir = mkdtempSync(join(tmpdir(), "ascon-mutant-"));
    try {
      const file = join(dir, "permutation.tuned.mutant.ts");
      writeFileSync(file, mutated);
      const mutant = (await import(pathToFileURL(file).href)) as { permuteTuned: PermutationFn };

      // Self-test fails.
      const state = stateFromHex(SELF_TEST_INPUT);
      mutant.permuteTuned(state, 12);
      expect(stateToHex(state)).not.toEqual(SELF_TEST_OUTPUT);

      // Cross-check against the readable permutation fails.
      const a = stateFromHex(SELF_TEST_OUTPUT);
      const b = a.slice();
      permute(a, 6);
      mutant.permuteTuned(b, 6);
      expect(stateToHex(b)).not.toEqual(stateToHex(a));

      // The KAT check fails.
      expect(() => checkAeadKats(ASCON_128_V12, KAT_FILES.ascon128, mutant.permuteTuned)).toThrow(/Count = 1 encrypt/);
      expect(() => checkHashKats(ASCON_HASH256_SP800_232, KAT_FILES.asconHash256, mutant.permuteTuned)).toThrow(/Count = 1/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
