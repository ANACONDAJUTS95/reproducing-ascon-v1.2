/**
 * Official Known-Answer Tests (KATs) for Ascon v1.2.
 *
 * Every record of every official file is its own test, so a failure names
 * the exact Count (and the error message gives the first differing byte).
 *
 * - Ascon-128 / Ascon-128a: encrypt(Key, Nonce, AD, PT) must equal CT
 *   (ciphertext || tag), and decrypt(CT) must give back PT.
 * - Ascon-Hash: asconHash(Msg) must equal MD.
 */

import { describe, it, expect } from "vitest";
import { encrypt, decrypt } from "../src/aead.js";
import { asconHash } from "../src/hash.js";
import { ASCON_128_V12, ASCON_128A_V12, type AeadVariant } from "../src/variants.js";
import { parseKat, loadKatFile, katBytes, KAT_FILES } from "./helpers/kat.js";
import { assertBytesEqual } from "./helpers/util.js";

/** Expected number of records per file (same numbers as the verify-kats manifest). */
const EXPECTED_RECORDS = { ascon128: 1089, ascon128a: 1089, asconHash: 1025 } as const;

const ASCON128_RECORDS = loadKatFile(KAT_FILES.ascon128);
const ASCON128A_RECORDS = loadKatFile(KAT_FILES.ascon128a);
const HASH_RECORDS = loadKatFile(KAT_FILES.asconHash);

describe("KAT parser", () => {
  const sample = "Count = 1\nKey = 0001\nPT = \nCT = AB\n\nCount = 2\nKey = 0203\nPT = 04\nCT = CDEF\n";

  it("parses LF files, with empty fields as empty arrays", () => {
    const records = parseKat(sample);
    expect(records.map((r) => r.count)).toEqual([1, 2]);
    expect(katBytes(records[0]!, "PT")).toEqual(new Uint8Array(0));
    expect(katBytes(records[1]!, "CT")).toEqual(new Uint8Array([0xcd, 0xef]));
  });

  it("parses CRLF files identically", () => {
    expect(parseKat(sample.replace(/\n/g, "\r\n"))).toEqual(parseKat(sample));
  });

  it("finds every record in the official files, numbered 1..N in order", () => {
    const files = [
      [ASCON128_RECORDS, EXPECTED_RECORDS.ascon128],
      [ASCON128A_RECORDS, EXPECTED_RECORDS.ascon128a],
      [HASH_RECORDS, EXPECTED_RECORDS.asconHash],
    ] as const;
    for (const [records, expected] of files) {
      expect(records.length).toBe(expected);
      expect(records.map((r) => r.count)).toEqual(Array.from({ length: expected }, (_, i) => i + 1));
    }
  });
});

/**
 * Registers one test per AEAD KAT record.
 *
 * @param variant - The variant to test.
 * @param records - Parsed KAT records for that variant.
 */
function describeAeadKats(variant: AeadVariant, records: ReturnType<typeof loadKatFile>): void {
  describe(`KAT ${variant.name} (v1.2)`, () => {
    it.each(records)("Count = $count", (record) => {
      const key = katBytes(record, "Key");
      const nonce = katBytes(record, "Nonce");
      const ad = katBytes(record, "AD");
      const plaintext = katBytes(record, "PT");
      const expectedCiphertext = katBytes(record, "CT");

      const ciphertext = encrypt(variant, key, nonce, ad, plaintext);
      assertBytesEqual(ciphertext, expectedCiphertext, `${variant.name} Count = ${record.count} encrypt`);

      const decrypted = decrypt(variant, key, nonce, ad, expectedCiphertext);
      if (decrypted === null) {
        throw new Error(`${variant.name} Count = ${record.count} decrypt: tag rejected (returned null)`);
      }
      assertBytesEqual(decrypted, plaintext, `${variant.name} Count = ${record.count} decrypt`);
    });
  });
}

describeAeadKats(ASCON_128_V12, ASCON128_RECORDS);
describeAeadKats(ASCON_128A_V12, ASCON128A_RECORDS);

describe("KAT Ascon-Hash (v1.2)", () => {
  it.each(HASH_RECORDS)("Count = $count", (record) => {
    const message = katBytes(record, "Msg");
    const expectedDigest = katBytes(record, "MD");
    assertBytesEqual(asconHash(message), expectedDigest, `Ascon-Hash Count = ${record.count}`);
  });
});
