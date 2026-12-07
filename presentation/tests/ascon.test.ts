import { beforeAll, describe, expect, it } from "vitest";
import {
  ASCON_128A_V12,
  ASCON_AEAD128_SP800_232,
  bytesToHex,
  decrypt,
  encrypt,
  hexToBytes,
} from "../lib/ascon";
import type { SiteData } from "../lib/data-types";
import { runKatRecord } from "../lib/kat-runner";
import { buildTimeline, realP12, words } from "../lib/round-steps";
import { buildSiteData } from "../scripts/extract";

let data: SiteData;

beforeAll(async () => {
  data = await buildSiteData();
});

const key = hexToBytes("000102030405060708090A0B0C0D0E0F");
const nonce = hexToBytes("101112131415161718191A1B1C1D1E1F");
const ad = new TextEncoder().encode("CSC766M");
const message = new TextEncoder().encode("hello ascon");

describe("KAT subset with the real code from ../src", () => {
  it("every bundled record passes (same checks as the repo tests)", () => {
    let total = 0;
    for (const file of data.katSubset.files) {
      for (const record of file.records) {
        expect(runKatRecord(file, record), `${file.variant} Count = ${record.count}`).toBe(true);
        total++;
      }
    }
    expect(total).toBe(100);
  });

  it("a corrupted expected value fails", () => {
    const file = data.katSubset.files[0]!;
    const record = file.records[0]!;
    const ct = record.fields["CT"]!;
    const broken = { ...record, fields: { ...record.fields, CT: (ct[0] === "0" ? "1" : "0") + ct.slice(1) } };
    expect(runKatRecord(file, broken)).toBe(false);
  });
});

describe("Live demo behaviour", () => {
  for (const variant of [ASCON_128A_V12, ASCON_AEAD128_SP800_232]) {
    it(`${variant.name}: encrypt -> decrypt round trip`, () => {
      const sealed = encrypt(variant, key, nonce, ad, message);
      expect(sealed.length).toBe(message.length + 16);
      expect(decrypt(variant, key, nonce, ad, sealed)).toEqual(message);
    });

    it(`${variant.name}: flipping one bit is rejected (decrypt returns null)`, () => {
      const sealed = encrypt(variant, key, nonce, ad, message);
      for (const byte of [0, message.length, sealed.length - 1]) {
        const tampered = sealed.slice();
        tampered[byte] = (tampered[byte] as number) ^ 0x01;
        expect(decrypt(variant, key, nonce, ad, tampered)).toBeNull();
      }
    });
  }

  it("the two versions give different output, and cross-version decrypt fails", () => {
    const v12 = encrypt(ASCON_128A_V12, key, nonce, ad, message);
    const sp = encrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, message);
    expect(bytesToHex(v12)).not.toBe(bytesToHex(sp));
    expect(decrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, v12)).toBeNull();
    expect(decrypt(ASCON_128A_V12, key, nonce, ad, sp)).toBeNull();
  });
});

describe("Permutation visualizer", () => {
  it("each step-by-step round equals src applyRound(), and p^12 gives the paper's vector", () => {
    const timeline = buildTimeline(data.selftest.input);
    expect(timeline).toHaveLength(1 + 12 * 3);
    const linear = timeline.filter((e) => e.step === "linear");
    expect(linear).toHaveLength(12);
    expect(linear.every((e) => e.matchesApplyRound === true)).toBe(true);
    const last = timeline.at(-1)!;
    expect(words(last.state)).toEqual([...data.selftest.expected]);
    expect(realP12(data.selftest.input)).toEqual([...data.selftest.expected]);
  });
});
