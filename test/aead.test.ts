/**
 * Property tests for Ascon-128 / Ascon-128a (v1.2), beyond the KATs:
 *
 *  - Tamper:      flipping one bit of ciphertext, tag, AD or nonce -> null.
 *  - Wrong key:   decrypting with any other key -> null.
 *  - Round-trip:  decrypt(encrypt(x)) === x for 500 random inputs per variant.
 *  - Boundary:    lengths 0, rate-1, rate, rate+1, 2*rate for PT and AD.
 *  - Call count:  how many p^12 / p^b calls each operation needs.
 *  - Input validation / handling: clear errors; inputs never modified.
 *
 * The describe() titles are also used by scripts/report-m2.ts to group
 * results, so keep their first words ("Tamper", "Round-trip", ...) stable.
 */

import { describe, it, expect } from "vitest";
import { encrypt, decrypt, encryptWithPermutation, decryptWithPermutation } from "../src/aead.js";
import { ASCON_128_V12, ASCON_128A_V12, type AeadVariant } from "../src/variants.js";
import { loadKatFile, katBytes, KAT_FILES, type KatRecord } from "./helpers/kat.js";
import {
  createRng,
  randomBytes,
  assertBytesEqual,
  flipBit,
  createCountingPermutation,
  sequentialBytes,
} from "./helpers/util.js";

const VARIANTS: readonly AeadVariant[] = [ASCON_128_V12, ASCON_128A_V12];

const KAT_RECORDS: ReadonlyMap<AeadVariant, readonly KatRecord[]> = new Map([
  [ASCON_128_V12, loadKatFile(KAT_FILES.ascon128)],
  [ASCON_128A_V12, loadKatFile(KAT_FILES.ascon128a)],
]);

/** The decoded fields of one AEAD KAT record. */
interface AeadCase {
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
function toCase(record: KatRecord): AeadCase {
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
 * Deterministic sample of KAT records for tamper / wrong-key tests:
 * every 13th record (Count 1, 14, 27, ...), which mixes many PT and AD lengths.
 *
 * @param variant - Which variant's records to sample.
 * @returns Decoded sample.
 */
function sampleCases(variant: AeadVariant): AeadCase[] {
  const records = KAT_RECORDS.get(variant) ?? [];
  return records.filter((record) => (record.count - 1) % 13 === 0).map(toCase);
}

/**
 * Picks a deterministic bit position inside an array of `length` bytes,
 * varying with the record so different bits get flipped.
 *
 * @param count - KAT Count number.
 * @param length - Array length in bytes (must be > 0).
 * @returns A bit index in 0 .. 8*length - 1.
 */
function bitFor(count: number, length: number): number {
  return (count * 37 + 11) % (length * 8);
}

// ---------------------------------------------------------------------------
// Tamper tests
// ---------------------------------------------------------------------------

for (const variant of VARIANTS) {
  const sample = sampleCases(variant);

  describe(`Tamper ${variant.name}`, () => {
    // Sanity: the untampered sample decrypts fine (otherwise "null" below would prove nothing).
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
}

// ---------------------------------------------------------------------------
// Wrong key
// ---------------------------------------------------------------------------

for (const variant of VARIANTS) {
  const sample = sampleCases(variant);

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
}

// ---------------------------------------------------------------------------
// Round-trip property test
// ---------------------------------------------------------------------------

/** One random round-trip case. */
interface RoundTripCase {
  readonly index: number;
  readonly key: Uint8Array;
  readonly nonce: Uint8Array;
  readonly ad: Uint8Array;
  readonly plaintext: Uint8Array;
}

/**
 * Generates seeded random cases with AD and plaintext lengths 0..100.
 *
 * @param seed - PRNG seed.
 * @param howMany - Number of cases.
 * @returns The cases.
 */
function makeRoundTripCases(seed: number, howMany: number): RoundTripCase[] {
  const rng = createRng(seed);
  const cases: RoundTripCase[] = [];
  for (let index = 0; index < howMany; index++) {
    cases.push({
      index,
      key: randomBytes(rng, 16),
      nonce: randomBytes(rng, 16),
      ad: randomBytes(rng, rng() % 101),
      plaintext: randomBytes(rng, rng() % 101),
    });
  }
  return cases;
}

for (const variant of VARIANTS) {
  const cases = makeRoundTripCases(variant.rateBytes === 8 ? 0x128 : 0x128a, 500);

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
}

// ---------------------------------------------------------------------------
// Boundary lengths
// ---------------------------------------------------------------------------

for (const variant of VARIANTS) {
  const r = variant.rateBytes;
  const lengths = [0, r - 1, r, r + 1, 2 * r];
  const katByLengths = new Map<string, KatRecord>();
  for (const record of KAT_RECORDS.get(variant) ?? []) {
    const key = `${(record.fields["AD"] ?? "").length / 2}/${(record.fields["PT"] ?? "").length / 2}`;
    katByLengths.set(key, record);
  }

  const combos: { adLength: number; ptLength: number }[] = [];
  for (const adLength of lengths) {
    for (const ptLength of lengths) {
      combos.push({ adLength, ptLength });
    }
  }

  describe(`Boundary ${variant.name}`, () => {
    // The KAT files use AD = 00 01 02 ... and PT = 00 01 02 ... with lengths
    // 0..32, so each boundary combination can be checked against an
    // official answer, not just against our own decryption.
    it.each(combos)("AD $adLength B, PT $ptLength B: matches KAT and round-trips", ({ adLength, ptLength }) => {
      const record = katByLengths.get(`${adLength}/${ptLength}`);
      if (record === undefined) {
        throw new Error(`no KAT record with AD ${adLength} B and PT ${ptLength} B`);
      }
      const c = toCase(record);
      expect(c.ad).toEqual(sequentialBytes(adLength));
      expect(c.plaintext).toEqual(sequentialBytes(ptLength));

      const sealed = encrypt(variant, c.key, c.nonce, c.ad, c.plaintext);
      assertBytesEqual(sealed, c.ciphertext, `${variant.name} boundary AD ${adLength}/PT ${ptLength}`);
      const opened = decrypt(variant, c.key, c.nonce, c.ad, sealed);
      expect(opened).not.toBeNull();
      assertBytesEqual(opened!, c.plaintext, `${variant.name} boundary decrypt AD ${adLength}/PT ${ptLength}`);
    });
  });
}

// ---------------------------------------------------------------------------
// Permutation-call counting
// ---------------------------------------------------------------------------

/**
 * Number of p^b calls the spec predicts for given AD / plaintext lengths:
 * one per padded AD block (none if AD is empty) plus one per FULL
 * plaintext block (the last, padded block is followed by finalization's
 * p^a instead).
 *
 * @param variant - AEAD variant.
 * @param adLength - AD length in bytes.
 * @param ptLength - Plaintext length in bytes.
 * @returns Expected number of p^b calls.
 */
function expectedRoundsBCalls(variant: AeadVariant, adLength: number, ptLength: number): number {
  const r = variant.rateBytes;
  const adBlocks = adLength === 0 ? 0 : Math.floor(adLength / r) + 1;
  return adBlocks + Math.floor(ptLength / r);
}

for (const variant of VARIANTS) {
  const r = variant.rateBytes;
  const key = sequentialBytes(16);
  const nonce = sequentialBytes(16);
  const empty = new Uint8Array(0);
  const shortLengths = Array.from({ length: r }, (_, i) => i); // 0 .. rate-1

  describe(`Call count ${variant.name}`, () => {
    // The claim being tested: with empty AD, a message shorter than the
    // rate needs only TWO permutation calls in total (p^12 at
    // initialization and p^12 at finalization), and no p^b at all.
    it.each(shortLengths)("empty AD, %i-byte message: exactly 2x p^12 and 0x p^b (encrypt and decrypt)", (length) => {
      const plaintext = sequentialBytes(length);

      const enc = createCountingPermutation();
      const sealed = encryptWithPermutation(variant, key, nonce, empty, plaintext, enc.permutation);
      expect(enc.calls.get(12) ?? 0).toBe(2);
      expect(enc.calls.get(variant.roundsB) ?? 0).toBe(0);
      expect([...enc.calls.keys()].sort()).toEqual([12]);
      // The counting wrapper must not change the result.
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

// ---------------------------------------------------------------------------
// Input validation and handling
// ---------------------------------------------------------------------------

describe("Input validation", () => {
  const key = sequentialBytes(16);
  const nonce = sequentialBytes(16);
  const empty = new Uint8Array(0);

  for (const variant of VARIANTS) {
    it(`${variant.name}: wrong key length throws RangeError`, () => {
      expect(() => encrypt(variant, new Uint8Array(15), nonce, empty, empty)).toThrow(/key must be 16 bytes/);
      expect(() => encrypt(variant, new Uint8Array(17), nonce, empty, empty)).toThrow(RangeError);
      expect(() => decrypt(variant, new Uint8Array(0), nonce, empty, new Uint8Array(16))).toThrow(RangeError);
    });

    it(`${variant.name}: wrong nonce length throws RangeError`, () => {
      expect(() => encrypt(variant, key, new Uint8Array(15), empty, empty)).toThrow(/nonce must be 16 bytes/);
      expect(() => decrypt(variant, key, new Uint8Array(17), empty, new Uint8Array(16))).toThrow(RangeError);
    });

    it(`${variant.name}: ciphertext shorter than the 16-byte tag throws RangeError`, () => {
      expect(() => decrypt(variant, key, nonce, empty, new Uint8Array(0))).toThrow(/at least 16 bytes/);
      expect(() => decrypt(variant, key, nonce, empty, new Uint8Array(15))).toThrow(RangeError);
    });

    it(`${variant.name}: non-Uint8Array inputs throw TypeError`, () => {
      const notBytes = [1, 2, 3] as unknown as Uint8Array;
      expect(() => encrypt(variant, notBytes, nonce, empty, empty)).toThrow(TypeError);
      expect(() => encrypt(variant, key, nonce, notBytes, empty)).toThrow(TypeError);
      expect(() => encrypt(variant, key, nonce, empty, notBytes)).toThrow(TypeError);
      expect(() => decrypt(variant, key, nonce, empty, notBytes)).toThrow(TypeError);
    });

    it(`${variant.name}: a 16-byte input (empty ciphertext + tag) is valid`, () => {
      const sealed = encrypt(variant, key, nonce, empty, empty);
      expect(sealed.length).toBe(16);
      expect(decrypt(variant, key, nonce, empty, sealed)).toEqual(new Uint8Array(0));
    });

    it(`${variant.name}: caller's input arrays are never modified`, () => {
      const rng = createRng(0xfeed);
      const inputs = {
        key: randomBytes(rng, 16),
        nonce: randomBytes(rng, 16),
        ad: randomBytes(rng, 37),
        plaintext: randomBytes(rng, 45),
      };
      const before = {
        key: inputs.key.slice(),
        nonce: inputs.nonce.slice(),
        ad: inputs.ad.slice(),
        plaintext: inputs.plaintext.slice(),
      };
      const sealed = encrypt(variant, inputs.key, inputs.nonce, inputs.ad, inputs.plaintext);
      const sealedBefore = sealed.slice();
      decrypt(variant, inputs.key, inputs.nonce, inputs.ad, sealed);
      decrypt(variant, inputs.key, inputs.nonce, inputs.ad, flipBit(sealed, 3)); // failing path too
      expect(inputs).toEqual(before);
      expect(sealed).toEqual(sealedBefore);
    });
  }

  it("unsupported variant settings throw TypeError", () => {
    const bad = { ...ASCON_128_V12, rateBytes: 12 } as unknown as AeadVariant;
    expect(() => encrypt(bad, key, nonce, empty, empty)).toThrow(TypeError);
  });
});

describe("Variants", () => {
  /**
   * Builds the v1.2 AEAD IV from its parameters: k || r || a || b || 0*,
   * each as one byte (sizes in bits).
   */
  function ivFromParameters(variant: AeadVariant): string {
    const bytes = [128, variant.rateBytes * 8, variant.roundsA, variant.roundsB, 0, 0, 0, 0];
    return bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  for (const variant of VARIANTS) {
    it(`${variant.name}: IV encodes key size, rate and round numbers`, () => {
      expect(variant.iv).toBe(ivFromParameters(variant));
    });
  }
});
