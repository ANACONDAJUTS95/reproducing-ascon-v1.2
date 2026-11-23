/**
 * Reusable AEAD property tests (tamper, wrong key, round-trip, boundary,
 * permutation-call counting), parameterized by variant.
 *
 * Milestone 2 wrote these tests for the v1.2 variants directly in
 * test/aead.test.ts (left unchanged). Milestone 3 registers the SAME
 * checks for Ascon-AEAD128 by calling `registerAeadPropertyTests` from
 * test/sp800-232.test.ts.
 *
 * The describe() titles start with the same words as in Milestone 2
 * ("Tamper", "Wrong key", "Round-trip", "Boundary", "Call count"), because
 * the report scripts group results by those words.
 */

import { describe, it, expect } from "vitest";
import { encrypt, decrypt, encryptWithPermutation, decryptWithPermutation } from "../../src/aead.js";
import type { AeadVariant } from "../../src/variants.js";
import { katBytes, type KatRecord } from "./kat.js";
import {
  createRng,
  randomBytes,
  assertBytesEqual,
  flipBit,
  createCountingPermutation,
  sequentialBytes,
} from "./util.js";

/** The decoded fields of one AEAD KAT record. */
export interface AeadCase {
  readonly count: number;
  readonly key: Uint8Array;
  readonly nonce: Uint8Array;
  readonly ad: Uint8Array;
  readonly plaintext: Uint8Array;
  readonly ciphertext: Uint8Array;
}

/**
 * Decodes an AEAD KAT record into byte arrays.
 *
 * @param record - Parsed KAT record.
 * @returns The record's fields as bytes.
 */
export function toAeadCase(record: KatRecord): AeadCase {
  return {
    count: record.count,
    key: katBytes(record, "Key"),
    nonce: katBytes(record, "Nonce"),
    ad: katBytes(record, "AD"),
    plaintext: katBytes(record, "PT"),
    ciphertext: katBytes(record, "CT"),
  };
}

/**
 * Picks a deterministic bit position inside an array of `length` bytes,
 * varying with the record so different bits get flipped.
 *
 * @param count - KAT Count number.
 * @param length - Array length in bytes (must be > 0).
 * @returns A bit index in 0 .. 8*length - 1.
 */
export function bitFor(count: number, length: number): number {
  return (count * 37 + 11) % (length * 8);
}

/**
 * Number of p^b calls the spec predicts: one per padded AD block (none if
 * AD is empty) plus one per FULL plaintext block.
 *
 * @param variant - AEAD variant.
 * @param adLength - AD length in bytes.
 * @param ptLength - Plaintext length in bytes.
 * @returns Expected number of p^b calls.
 */
export function expectedRoundsBCalls(variant: AeadVariant, adLength: number, ptLength: number): number {
  const r = variant.rateBytes;
  const adBlocks = adLength === 0 ? 0 : Math.floor(adLength / r) + 1;
  return adBlocks + Math.floor(ptLength / r);
}

/**
 * The counting pattern a KAT file uses for its inputs: AD and PT are
 * `start, start+1, ...`. Used to double-check that the boundary test
 * picked the right KAT record.
 */
export interface KatDataPattern {
  /** First byte of every PT field (0x00 for v1.2, 0x20 for SP 800-232). */
  readonly plaintextStart: number;
  /** First byte of every AD field (0x00 for v1.2, 0x30 for SP 800-232). */
  readonly adStart: number;
}

/**
 * Registers the full set of AEAD property tests for one variant.
 *
 * @param variant - The AEAD variant under test.
 * @param records - That variant's official KAT records (used for samples and boundary answers).
 * @param roundTripSeed - Seed for the 500 random round-trip cases.
 * @param pattern - The KAT file's PT / AD counting pattern.
 */
export function registerAeadPropertyTests(
  variant: AeadVariant,
  records: readonly KatRecord[],
  roundTripSeed: number,
  pattern: KatDataPattern,
): void {
  // Every 13th record (Count 1, 14, 27, ...) mixes many PT and AD lengths.
  const sample = records.filter((record) => (record.count - 1) % 13 === 0).map(toAeadCase);

  describe(`Tamper ${variant.name}`, () => {
    it.each(sample)("Count = $count: untampered input decrypts", (c) => {
      expect(decrypt(variant, c.key, c.nonce, c.ad, c.ciphertext)).not.toBeNull();
    });

    const withCiphertext = sample.filter((c) => c.plaintext.length > 0);
    it.each(withCiphertext)("Count = $count: one flipped ciphertext bit -> null", (c) => {
      // A bit inside the ciphertext part only (the first plaintext.length bytes), not the tag.
      const tampered = flipBit(c.ciphertext, bitFor(c.count, c.plaintext.length));
      expect(decrypt(variant, c.key, c.nonce, c.ad, tampered)).toBeNull();
    });

    it.each(sample)("Count = $count: one flipped tag bit -> null", (c) => {
      const tagStartBit = c.plaintext.length * 8;
      const tampered = flipBit(c.ciphertext, tagStartBit + bitFor(c.count, 16));
      expect(decrypt(variant, c.key, c.nonce, c.ad, tampered)).toBeNull();
    });

    const withAd = sample.filter((c) => c.ad.length > 0);
    it.each(withAd)("Count = $count: one flipped AD bit -> null", (c) => {
      const tamperedAd = flipBit(c.ad, bitFor(c.count, c.ad.length));
      expect(decrypt(variant, c.key, c.nonce, tamperedAd, c.ciphertext)).toBeNull();
    });

    it.each(sample)("Count = $count: one flipped nonce bit -> null", (c) => {
      const tamperedNonce = flipBit(c.nonce, bitFor(c.count, 16));
      expect(decrypt(variant, c.key, tamperedNonce, c.ad, c.ciphertext)).toBeNull();
    });

    it("extra / missing bytes -> null", () => {
      const c = sample.find((s) => s.plaintext.length > 0)!;
      const longer = new Uint8Array(c.ciphertext.length + 1);
      longer.set(c.ciphertext);
      expect(decrypt(variant, c.key, c.nonce, c.ad, longer)).toBeNull();
      expect(decrypt(variant, c.key, c.nonce, c.ad, c.ciphertext.subarray(1))).toBeNull();
    });
  });

  describe(`Wrong key ${variant.name}`, () => {
    it.each(sample)("Count = $count: key with one flipped bit -> null", (c) => {
      const wrongKey = flipBit(c.key, bitFor(c.count, 16));
      expect(decrypt(variant, wrongKey, c.nonce, c.ad, c.ciphertext)).toBeNull();
    });

    it.each(sample)("Count = $count: unrelated key -> null", (c) => {
      const wrongKey = new Uint8Array(16).fill(0xa5);
      expect(decrypt(variant, wrongKey, c.nonce, c.ad, c.ciphertext)).toBeNull();
    });
  });

  // Round-trip: 500 seeded random cases with AD and PT lengths 0..100.
  const rng = createRng(roundTripSeed);
  const cases = Array.from({ length: 500 }, (_, index) => ({
    index,
    key: randomBytes(rng, 16),
    nonce: randomBytes(rng, 16),
    ad: randomBytes(rng, rng() % 101),
    plaintext: randomBytes(rng, rng() % 101),
  }));

  describe(`Round-trip ${variant.name}`, () => {
    it.each(cases)("case #$index", (c) => {
      const label = `${variant.name} round-trip #${c.index} (ad ${c.ad.length} B, pt ${c.plaintext.length} B)`;
      const sealed = encrypt(variant, c.key, c.nonce, c.ad, c.plaintext);
      expect(sealed.length).toBe(c.plaintext.length + 16);
      const opened = decrypt(variant, c.key, c.nonce, c.ad, sealed);
      if (opened === null) {
        throw new Error(`${label}: decrypt returned null`);
      }
      assertBytesEqual(opened, c.plaintext, label);
    });
  });

  // Boundary lengths, each checked against the official KAT answer.
  const r = variant.rateBytes;
  const lengths = [0, r - 1, r, r + 1, 2 * r];
  const byLengths = new Map<string, KatRecord>();
  for (const record of records) {
    byLengths.set(`${(record.fields["AD"] ?? "").length / 2}/${(record.fields["PT"] ?? "").length / 2}`, record);
  }
  const combos = lengths.flatMap((adLength) => lengths.map((ptLength) => ({ adLength, ptLength })));

  describe(`Boundary ${variant.name}`, () => {
    it.each(combos)("AD $adLength B, PT $ptLength B: matches KAT and round-trips", ({ adLength, ptLength }) => {
      const record = byLengths.get(`${adLength}/${ptLength}`);
      if (record === undefined) {
        throw new Error(`no KAT record with AD ${adLength} B and PT ${ptLength} B`);
      }
      const c = toAeadCase(record);
      expect(c.ad).toEqual(sequentialBytes(adLength, pattern.adStart));
      expect(c.plaintext).toEqual(sequentialBytes(ptLength, pattern.plaintextStart));

      const sealed = encrypt(variant, c.key, c.nonce, c.ad, c.plaintext);
      assertBytesEqual(sealed, c.ciphertext, `${variant.name} boundary AD ${adLength}/PT ${ptLength}`);
      const opened = decrypt(variant, c.key, c.nonce, c.ad, sealed);
      expect(opened).not.toBeNull();
      assertBytesEqual(opened!, c.plaintext, `${variant.name} boundary decrypt AD ${adLength}/PT ${ptLength}`);
    });
  });

  // Permutation-call counting via dependency injection (no counter in permute()).
  const key = sequentialBytes(16);
  const nonce = sequentialBytes(16);
  const empty = new Uint8Array(0);
  const shortLengths = Array.from({ length: r }, (_, i) => i);

  describe(`Call count ${variant.name}`, () => {
    it.each(shortLengths)("empty AD, %i-byte message: exactly 2x p^12 and 0x p^b (encrypt and decrypt)", (length) => {
      const plaintext = sequentialBytes(length);

      const enc = createCountingPermutation();
      const sealed = encryptWithPermutation(variant, key, nonce, empty, plaintext, enc.permutation);
      expect(enc.calls.get(12) ?? 0).toBe(2);
      expect(enc.calls.get(variant.roundsB) ?? 0).toBe(0);
      expect([...enc.calls.keys()].sort()).toEqual([12]);
      assertBytesEqual(sealed, encrypt(variant, key, nonce, empty, plaintext), "counting wrapper output");

      const dec = createCountingPermutation();
      const opened = decryptWithPermutation(variant, key, nonce, empty, sealed, dec.permutation);
      expect(opened).not.toBeNull();
      expect(dec.calls.get(12) ?? 0).toBe(2);
      expect(dec.calls.get(variant.roundsB) ?? 0).toBe(0);
    });

    it("all AD / PT lengths 0..40: p^12 = 2 and p^b = AD blocks + full PT blocks", () => {
      let checked = 0;
      for (let adLength = 0; adLength <= 40; adLength++) {
        for (let ptLength = 0; ptLength <= 40; ptLength++) {
          const counter = createCountingPermutation();
          const sealed = encryptWithPermutation(
            variant,
            key,
            nonce,
            sequentialBytes(adLength),
            sequentialBytes(ptLength),
            counter.permutation,
          );
          const label = `AD ${adLength} B, PT ${ptLength} B`;
          expect(counter.calls.get(12) ?? 0, label).toBe(2);
          expect(counter.calls.get(variant.roundsB) ?? 0, label).toBe(expectedRoundsBCalls(variant, adLength, ptLength));

          const decCounter = createCountingPermutation();
          decryptWithPermutation(variant, key, nonce, sequentialBytes(adLength), sealed, decCounter.permutation);
          expect(decCounter.calls, `decrypt ${label}`).toEqual(counter.calls);
          checked++;
        }
      }
      expect(checked).toBe(41 * 41);
    });
  });
}
