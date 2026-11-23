/**
 * Parser for the NIST LWC Known-Answer Test (KAT) file format.
 *
 * A KAT file is a list of records separated by blank lines, e.g.
 *
 *   Count = 34
 *   Key = 000102030405060708090A0B0C0D0E0F
 *   Nonce = 000102030405060708090A0B0C0D0E0F
 *   PT = 00
 *   AD =
 *   CT = BC18C3F4E39ECA7222490D967C79BFFC92
 *
 * Hash files use "Msg" and "MD" instead. An empty field ("PT = ") means an
 * empty byte array. Both LF and CRLF line endings are accepted.
 *
 * This file lives in test/helpers (not test/*.test.ts), so Vitest does not
 * run it as a test file; the tests and the report script import it.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hexToBytes } from "../../src/hex.js";

/** One KAT record: its Count number plus all "Name = value" fields as text. */
export interface KatRecord {
  readonly count: number;
  readonly fields: Readonly<Record<string, string>>;
}

/** Repository root (two folders above test/helpers). */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Location of each KAT file, relative to the repo root. */
export const KAT_FILES = {
  // Ascon v1.2 (ascon-c tag v1.2.8)
  ascon128: "test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt",
  ascon128a: "test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt",
  asconHash: "test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt",
  // NIST SP 800-232 (ascon-c commit 446347f2...)
  asconAead128: "test/kat/sp800-232/asconaead128/LWC_AEAD_KAT_128_128.txt",
  asconHash256: "test/kat/sp800-232/asconhash256/LWC_HASH_KAT_128_256.txt",
} as const;

/**
 * Parses the text of a KAT file into records.
 *
 * @param text - Whole file contents (LF or CRLF line endings).
 * @returns Records in file order.
 * @throws Error if a line has no "=" or a record has no valid "Count".
 */
export function parseKat(text: string): KatRecord[] {
  const normalized = text.replace(/\r\n/g, "\n");
  const blocks = normalized.split(/\n[ \t]*\n/);
  const records: KatRecord[] = [];

  for (const block of blocks) {
    const lines = block.split("\n").filter((line) => line.trim() !== "");
    if (lines.length === 0) {
      continue;
    }
    const fields: Record<string, string> = {};
    for (const line of lines) {
      const equalsAt = line.indexOf("=");
      if (equalsAt === -1) {
        throw new Error(`KAT line without "=": "${line}"`);
      }
      const name = line.slice(0, equalsAt).trim();
      const value = line.slice(equalsAt + 1).trim();
      fields[name] = value;
    }
    const countText = fields["Count"];
    const count = Number(countText);
    if (countText === undefined || !Number.isInteger(count)) {
      throw new Error(`KAT record without a valid Count: ${JSON.stringify(fields)}`);
    }
    records.push({ count, fields });
  }
  return records;
}

/**
 * Reads and parses a KAT file from the repository.
 *
 * @param repoPath - Path relative to the repo root (forward slashes).
 * @returns Parsed records.
 */
export function loadKatFile(repoPath: string): KatRecord[] {
  const text = readFileSync(join(REPO_ROOT, ...repoPath.split("/")), "utf8");
  return parseKat(text);
}

/**
 * Returns one field of a record as bytes ("PT = " gives an empty array).
 *
 * @param record - A parsed record.
 * @param field - Field name, e.g. "Key", "PT", "CT", "Msg", "MD".
 * @returns The decoded bytes.
 * @throws Error if the field is missing.
 */
export function katBytes(record: KatRecord, field: string): Uint8Array {
  const value = record.fields[field];
  if (value === undefined) {
    throw new Error(`KAT record Count = ${record.count} has no field "${field}"`);
  }
  return hexToBytes(value);
}
