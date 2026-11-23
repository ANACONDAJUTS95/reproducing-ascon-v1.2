/**
 * NIST SP 800-232 tests: Ascon-AEAD128 and Ascon-Hash256.
 *
 *  - Every official KAT record (ascon-c commit 446347f2...) is its own test.
 *  - Ascon-Hash256 initial-state self-test.
 *  - The same tamper / wrong-key / round-trip / boundary / call-count checks
 *    as Milestone 2 (via test/helpers/aead-properties.ts).
 *  - Unit tests of the SP 800-232 branches of the version helpers.
 *  - Input validation for the new variant.
 */

import { describe, it, expect } from "vitest";
import { encrypt, decrypt } from "../src/aead.js";
import { asconHash256, hashWithPermutation } from "../src/hash.js";
import {
  ASCON_AEAD128_SP800_232,
  ASCON_HASH256_SP800_232,
  ASCON_128A_V12,
  type AeadVariant,
  type HashVariant,
} from "../src/variants.js";
import { load64, store64, pad, applyDomainSeparation } from "../src/version-helpers.js";
import { permute } from "../src/permutation.js";
import { permuteBigInt } from "../src/permutation.bigint.js";
import { stateToHex, bigintFromHex, bigintToHex } from "../src/hex.js";
import type { PermutationFn } from "../src/aead.js";
import { loadKatFile, katBytes, KAT_FILES } from "./helpers/kat.js";
import { assertBytesEqual, createCountingPermutation, sequentialBytes } from "./helpers/util.js";
import { registerAeadPropertyTests } from "./helpers/aead-properties.js";

const AEAD128_RECORDS = loadKatFile(KAT_FILES.asconAead128);
const HASH256_RECORDS = loadKatFile(KAT_FILES.asconHash256);

/** Hash256 initial state given for the self-test (p^12 of IV || 0^256). */
const HASH256_INITIAL_STATE = [
  "9b1e5494e934d681",
  "4bc3a01e333751d2",
  "ae65396c6b34b81a",
  "3c7fd4a4d56a4db3",
  "1a5c464906c5976d",
];

// ---------------------------------------------------------------------------
// Official KATs
// ---------------------------------------------------------------------------

describe("KAT parser SP 800-232", () => {
  it("finds every record in the SP 800-232 files, numbered 1..N in order", () => {
    expect(AEAD128_RECORDS.map((r) => r.count)).toEqual(Array.from({ length: 1089 }, (_, i) => i + 1));
    expect(HASH256_RECORDS.map((r) => r.count)).toEqual(Array.from({ length: 1025 }, (_, i) => i + 1));
  });
});

describe("KAT Ascon-AEAD128 (SP 800-232)", () => {
  it.each(AEAD128_RECORDS)("Count = $count", (record) => {
    const key = katBytes(record, "Key");
    const nonce = katBytes(record, "Nonce");
    const ad = katBytes(record, "AD");
    const plaintext = katBytes(record, "PT");
    const expectedCiphertext = katBytes(record, "CT");
    const label = `Ascon-AEAD128 Count = ${record.count}`;

    assertBytesEqual(encrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, plaintext), expectedCiphertext, `${label} encrypt`);

    const decrypted = decrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, expectedCiphertext);
    if (decrypted === null) {
      throw new Error(`${label} decrypt: tag rejected (returned null)`);
    }
    assertBytesEqual(decrypted, plaintext, `${label} decrypt`);
  });
});

describe("KAT Ascon-Hash256 (SP 800-232)", () => {
  it.each(HASH256_RECORDS)("Count = $count", (record) => {
    assertBytesEqual(
      asconHash256(katBytes(record, "Msg")),
      katBytes(record, "MD"),
      `Ascon-Hash256 Count = ${record.count}`,
    );
  });
});

// ---------------------------------------------------------------------------
// Hash256 extras
// ---------------------------------------------------------------------------

describe("Hash256", () => {
  it("initial state p^12(IV || 0^256) equals the given self-test values", () => {
    let firstState: string[] | null = null;
    const capture: PermutationFn = (state, rounds) => {
      permute(state, rounds);
      firstState ??= stateToHex(state);
    };
    hashWithPermutation(ASCON_HASH256_SP800_232, new Uint8Array(0), capture);
    expect(firstState).toEqual(HASH256_INITIAL_STATE);
  });

  it("the BigInt reference permutation gives the same Hash256 initial state", () => {
    const state = [ASCON_HASH256_SP800_232.iv, "0", "0", "0", "0"].map((hex) => bigintFromHex(hex.padStart(16, "0")));
    permuteBigInt(state, 12);
    expect(state.map((word) => bigintToHex(word))).toEqual(HASH256_INITIAL_STATE);
  });

  it("always returns 32 bytes and does not modify the message", () => {
    for (let length = 0; length < 70; length++) {
      const message = sequentialBytes(length);
      const copy = message.slice();
      expect(asconHash256(message).length).toBe(32);
      expect(message).toEqual(copy);
    }
  });

  it("non-Uint8Array input and unsupported hash variants throw TypeError", () => {
    expect(() => asconHash256("abc" as unknown as Uint8Array)).toThrow(TypeError);
    const mixed = { ...ASCON_HASH256_SP800_232, version: "v1.2" } as HashVariant;
    expect(() => hashWithPermutation(mixed, new Uint8Array(0))).toThrow(TypeError);
  });
});

describe("Call count Ascon-Hash256", () => {
  it("message lengths 0..40: p^12 calls = padded blocks + 4 (1 init + blocks + 3 squeeze), nothing else", () => {
    for (let length = 0; length <= 40; length++) {
      const counter = createCountingPermutation();
      hashWithPermutation(ASCON_HASH256_SP800_232, sequentialBytes(length), counter.permutation);
      const blocks = Math.floor(length / 8) + 1;
      expect(counter.calls.get(12), `length ${length}`).toBe(blocks + 4);
      expect([...counter.calls.keys()]).toEqual([12]);
    }
  });
});

// ---------------------------------------------------------------------------
// Property tests (same as Milestone 2)
// ---------------------------------------------------------------------------

// The SP 800-232 AEAD KATs count PT from 0x20 and AD from 0x30 (the v1.2
// files count both from 0x00); the boundary test checks this exactly.
registerAeadPropertyTests(ASCON_AEAD128_SP800_232, AEAD128_RECORDS, 0x232, { plaintextStart: 0x20, adStart: 0x30 });

describe("KAT data pattern SP 800-232", () => {
  it("every Ascon-AEAD128 record uses Key 00.., Nonce 10.., PT 20.., AD 30..", () => {
    for (const record of AEAD128_RECORDS) {
      const pt = katBytes(record, "PT");
      const ad = katBytes(record, "AD");
      expect(katBytes(record, "Key")).toEqual(sequentialBytes(16, 0x00));
      expect(katBytes(record, "Nonce")).toEqual(sequentialBytes(16, 0x10));
      expect(pt).toEqual(sequentialBytes(pt.length, 0x20));
      expect(ad).toEqual(sequentialBytes(ad.length, 0x30));
    }
  });
});

// ---------------------------------------------------------------------------
// Version helpers: the SP 800-232 branches
// ---------------------------------------------------------------------------

describe("Version helpers", () => {
  const bytes = sequentialBytes(8); // 00 01 02 03 04 05 06 07

  it("load64: v1.2 is big-endian, SP 800-232 is little-endian", () => {
    expect(load64(bytes, 0, "v1.2")).toEqual([0x00010203, 0x04050607]); // 0x0001020304050607
    expect(load64(bytes, 0, "sp800-232")).toEqual([0x07060504, 0x03020100]); // 0x0706050403020100
  });

  it("store64 is the exact inverse of load64 for both versions", () => {
    for (const version of ["v1.2", "sp800-232"] as const) {
      const [hi, lo] = load64(bytes, 0, version);
      const out = new Uint8Array(8);
      store64(hi, lo, out, 0, version);
      expect(out).toEqual(bytes);
    }
  });

  it("pad: 0x80 marker for v1.2, 0x01 for SP 800-232; full extra block on exact multiples", () => {
    expect(pad(new Uint8Array([0xaa]), 8, "sp800-232")).toEqual(new Uint8Array([0xaa, 0x01, 0, 0, 0, 0, 0, 0]));
    expect(pad(new Uint8Array([0xaa]), 8, "v1.2")).toEqual(new Uint8Array([0xaa, 0x80, 0, 0, 0, 0, 0, 0]));
    const full = sequentialBytes(16);
    const padded = pad(full, 16, "sp800-232");
    expect(padded.length).toBe(32);
    expect(padded[16]).toBe(0x01);
    expect(pad(new Uint8Array(0), 16, "sp800-232")[0]).toBe(0x01);
  });

  it("domain separation: v1.2 flips the lowest bit of x4, SP 800-232 the highest", () => {
    const v12 = new Uint32Array(10);
    applyDomainSeparation(v12, "v1.2");
    expect(stateToHex(v12)[4]).toBe("0000000000000001");
    const sp = new Uint32Array(10);
    applyDomainSeparation(sp, "sp800-232");
    expect(stateToHex(sp)[4]).toBe("8000000000000000");
    // Nothing else in the state changes.
    expect(stateToHex(sp).slice(0, 4)).toEqual(Array(4).fill("0000000000000000"));
  });
});

describe("Variants SP 800-232", () => {
  /**
   * Rebuilds an SP 800-232 IV from its parameters using the layout
   * documented in src/variants.ts (bytes listed lowest first):
   * id, 0, (b << 4 | a), length (16 bits), rate in bytes, 0, 0.
   * This checks that the documented decoding is self-consistent for both IVs.
   */
  function ivFromParameters(id: number, a: number, b: number, lengthBits: number, rateBytes: number): string {
    const bytesLowFirst = [id, 0, (b << 4) | a, lengthBits & 0xff, lengthBits >>> 8, rateBytes, 0, 0];
    return bytesLowFirst
      .reverse()
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }

  it("Ascon-AEAD128 IV encodes id 1, a=12, b=8, 128-bit tag, 16-byte rate", () => {
    expect(ASCON_AEAD128_SP800_232.iv).toBe(ivFromParameters(1, 12, 8, 128, 16));
  });

  it("Ascon-Hash256 IV encodes id 2, a=12, b=12, 256-bit output, 8-byte rate", () => {
    expect(ASCON_HASH256_SP800_232.iv).toBe(ivFromParameters(2, 12, 12, 256, 8));
  });

  it("Ascon-AEAD128 has the same rate and rounds as Ascon-128a", () => {
    expect(ASCON_AEAD128_SP800_232.rateBytes).toBe(ASCON_128A_V12.rateBytes);
    expect(ASCON_AEAD128_SP800_232.roundsA).toBe(ASCON_128A_V12.roundsA);
    expect(ASCON_AEAD128_SP800_232.roundsB).toBe(ASCON_128A_V12.roundsB);
  });
});

// ---------------------------------------------------------------------------
// Input validation for the new variant
// ---------------------------------------------------------------------------

describe("Input validation SP 800-232", () => {
  const key = sequentialBytes(16);
  const nonce = sequentialBytes(16);
  const empty = new Uint8Array(0);
  const v = ASCON_AEAD128_SP800_232;

  it("wrong key / nonce length and too-short ciphertext throw RangeError", () => {
    expect(() => encrypt(v, new Uint8Array(15), nonce, empty, empty)).toThrow(/key must be 16 bytes/);
    expect(() => encrypt(v, key, new Uint8Array(17), empty, empty)).toThrow(/nonce must be 16 bytes/);
    expect(() => decrypt(v, key, nonce, empty, new Uint8Array(15))).toThrow(/at least 16 bytes/);
  });

  it("mixed or modified variants are rejected (only the three supported ones are accepted)", () => {
    const mixes: AeadVariant[] = [
      { ...ASCON_AEAD128_SP800_232, version: "v1.2" }, // SP IV with v1.2 conventions
      { ...ASCON_128A_V12, version: "sp800-232" }, // v1.2 IV with SP conventions
      { ...ASCON_AEAD128_SP800_232, roundsB: 6 },
      { ...ASCON_AEAD128_SP800_232, iv: "00001000808c0002" },
    ];
    for (const variant of mixes) {
      expect(() => encrypt(variant, key, nonce, empty, empty)).toThrow(TypeError);
      expect(() => decrypt(variant, key, nonce, empty, new Uint8Array(16))).toThrow(TypeError);
    }
  });

  it("a structurally identical copy of a supported variant is accepted", () => {
    const copy = { ...ASCON_AEAD128_SP800_232 };
    expect(encrypt(copy, key, nonce, empty, empty)).toEqual(encrypt(v, key, nonce, empty, empty));
  });

  it("caller's input arrays are never modified", () => {
    const inputs = { key: key.slice(), nonce: nonce.slice(), ad: sequentialBytes(21), plaintext: sequentialBytes(33) };
    const before = structuredClone(inputs);
    const sealed = encrypt(v, inputs.key, inputs.nonce, inputs.ad, inputs.plaintext);
    const sealedBefore = sealed.slice();
    decrypt(v, inputs.key, inputs.nonce, inputs.ad, sealed);
    expect(inputs).toEqual(before);
    expect(sealed).toEqual(sealedBefore);
  });
});
