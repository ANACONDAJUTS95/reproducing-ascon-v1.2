/**
 * Runs official KAT records with the real implementation from ../src.
 * Used by the browser Web Worker (slide "Correctness") and by the tests.
 *
 * Same checks as the repository's own tests (test/kat.test.ts,
 * test/sp800-232.test.ts): AEAD records check encrypt == CT and
 * decrypt == PT; hash records check the digest == MD.
 */

import {
  ASCON_128A_V12,
  ASCON_128_V12,
  ASCON_AEAD128_SP800_232,
  asconHash,
  asconHash256,
  bytesToHex,
  decrypt,
  encrypt,
  hexToBytes,
  type AeadVariant,
} from "./ascon";
import type { KatRecordJson, KatSubsetFile, VariantKey } from "./data-types";

const AEAD: Partial<Record<VariantKey, AeadVariant>> = {
  ASCON_128_V12,
  ASCON_128A_V12,
  ASCON_AEAD128_SP800_232,
};

const HASH: Partial<Record<VariantKey, (m: Uint8Array) => Uint8Array>> = {
  ASCON_HASH_V12: asconHash,
  ASCON_HASH256_SP800_232: asconHash256,
};

function field(record: KatRecordJson, name: string): Uint8Array {
  const value = record.fields[name];
  if (value === undefined) {
    throw new Error(`Count = ${record.count}: no field ${name}`);
  }
  return hexToBytes(value);
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && bytesToHex(a) === bytesToHex(b);
}

/** Runs one KAT record; returns true if every check passes. */
export function runKatRecord(file: Pick<KatSubsetFile, "variantKey" | "kind">, record: KatRecordJson): boolean {
  if (file.kind === "hash") {
    const hash = HASH[file.variantKey];
    if (hash === undefined) {
      throw new Error(`no hash function for ${file.variantKey}`);
    }
    return same(hash(field(record, "Msg")), field(record, "MD"));
  }
  const variant = AEAD[file.variantKey];
  if (variant === undefined) {
    throw new Error(`no AEAD variant for ${file.variantKey}`);
  }
  const key = field(record, "Key");
  const nonce = field(record, "Nonce");
  const ad = field(record, "AD");
  const pt = field(record, "PT");
  const ct = field(record, "CT");
  if (!same(encrypt(variant, key, nonce, ad, pt), ct)) {
    return false;
  }
  const back = decrypt(variant, key, nonce, ad, ct);
  return back !== null && same(back, pt);
}
