/**
 * Helpers for reading and printing 64-bit words as hexadecimal text.
 *
 * The paper writes every state word as 16 hex characters
 * (16 hex chars x 4 bits = 64 bits), most significant digit first,
 * e.g. "00400c0000000100". These helpers convert between that text form
 * and the two in-memory forms used in this project:
 *
 *   1. Uint32Array(10): each 64-bit word stored as two 32-bit halves.
 *      Layout: [x0.hi, x0.lo, x1.hi, x1.lo, ..., x4.hi, x4.lo]
 *   2. bigint[5]: each 64-bit word stored as one BigInt (reference version).
 */

import { STATE_WORDS } from "./constants.js";

/** Exactly 16 hexadecimal characters, nothing else (no "0x" prefix). */
const HEX_WORD_PATTERN = /^[0-9a-fA-F]{16}$/;

/** The largest value a 64-bit unsigned word can hold: 2^64 - 1. */
const MAX_UINT64 = 0xffffffffffffffffn;

/** Number of 32-bit slots in a Uint32Array state (two per word). */
const STATE_LENGTH = STATE_WORDS * 2;

/**
 * Throws if `hex` is not exactly 16 hex characters.
 *
 * @param hex - The text to validate.
 * @throws TypeError if the text is not a valid 64-bit hex word.
 */
function assertHexWord(hex: string): void {
  if (!HEX_WORD_PATTERN.test(hex)) {
    throw new TypeError(`Expected exactly 16 hex characters, got "${hex}"`);
  }
}

/**
 * Parses one 16-character hex word into its high and low 32-bit halves.
 *
 * Example: "00400c0000000100" -> [0x00400c00, 0x00000100]
 *
 * @param hex - 16 hex characters, most significant first.
 * @returns A pair [hi, lo] of unsigned 32-bit numbers.
 */
export function parseWordHex(hex: string): [number, number] {
  assertHexWord(hex);
  const hi = parseInt(hex.slice(0, 8), 16) >>> 0;
  const lo = parseInt(hex.slice(8, 16), 16) >>> 0;
  return [hi, lo];
}

/**
 * Formats a 64-bit word, given as two 32-bit halves, as 16 hex characters.
 *
 * Each half is padded to 8 characters so leading zeros are not lost.
 *
 * @param hi - Upper 32 bits of the word.
 * @param lo - Lower 32 bits of the word.
 * @returns 16 lowercase hex characters.
 */
export function formatWordHex(hi: number, lo: number): string {
  const hiText = (hi >>> 0).toString(16).padStart(8, "0");
  const loText = (lo >>> 0).toString(16).padStart(8, "0");
  return hiText + loText;
}

/**
 * Builds a Uint32Array state from five 16-character hex words (x0..x4).
 *
 * @param words - Exactly five hex strings, x0 first.
 * @returns A new Uint32Array(10) in [hi, lo, hi, lo, ...] layout.
 * @throws RangeError if the number of words is not five.
 */
export function stateFromHex(words: readonly string[]): Uint32Array {
  if (words.length !== STATE_WORDS) {
    throw new RangeError(`Expected ${STATE_WORDS} words, got ${words.length}`);
  }
  const state = new Uint32Array(STATE_LENGTH);
  for (let i = 0; i < STATE_WORDS; i++) {
    const [hi, lo] = parseWordHex(words[i] as string);
    state[2 * i] = hi;
    state[2 * i + 1] = lo;
  }
  return state;
}

/**
 * Converts a Uint32Array state into five 16-character hex words (x0..x4).
 *
 * @param state - A Uint32Array(10) in [hi, lo, hi, lo, ...] layout.
 * @returns Five lowercase hex strings, x0 first.
 * @throws RangeError if the state does not have 10 entries.
 */
export function stateToHex(state: Uint32Array): string[] {
  if (state.length !== STATE_LENGTH) {
    throw new RangeError(`Expected a Uint32Array of length ${STATE_LENGTH}, got ${state.length}`);
  }
  const words: string[] = [];
  for (let i = 0; i < STATE_WORDS; i++) {
    words.push(formatWordHex(state[2 * i] as number, state[2 * i + 1] as number));
  }
  return words;
}

/**
 * Parses one 16-character hex word into a BigInt.
 *
 * @param hex - 16 hex characters, most significant first.
 * @returns The word as a non-negative BigInt below 2^64.
 */
export function bigintFromHex(hex: string): bigint {
  assertHexWord(hex);
  return BigInt("0x" + hex);
}

/**
 * Formats a 64-bit BigInt as 16 hex characters (zero-padded).
 *
 * @param word - A BigInt in the range 0 .. 2^64 - 1.
 * @returns 16 lowercase hex characters.
 * @throws RangeError if the value does not fit in 64 unsigned bits.
 */
export function bigintToHex(word: bigint): string {
  if (word < 0n || word > MAX_UINT64) {
    throw new RangeError(`Value does not fit in 64 unsigned bits: ${word.toString()}`);
  }
  return word.toString(16).padStart(16, "0");
}

/**
 * Converts a Uint32Array state into an array of five BigInt words.
 *
 * Used by the tests to feed the same input into both implementations.
 *
 * @param state - A Uint32Array(10) in [hi, lo, hi, lo, ...] layout.
 * @returns Five BigInts, x0 first.
 */
export function stateToBigInts(state: Uint32Array): bigint[] {
  return stateToHex(state).map((hex) => bigintFromHex(hex));
}

/**
 * Converts five BigInt words into a Uint32Array state.
 *
 * @param words - Five BigInts in the range 0 .. 2^64 - 1, x0 first.
 * @returns A new Uint32Array(10) in [hi, lo, hi, lo, ...] layout.
 */
export function stateFromBigInts(words: readonly bigint[]): Uint32Array {
  return stateFromHex(words.map((word) => bigintToHex(word)));
}

/** Any even number of hex characters (including zero characters). */
const HEX_BYTES_PATTERN = /^(?:[0-9a-fA-F]{2})*$/;

/**
 * Parses a hex string of any even length into bytes.
 *
 * Example: "00ff10" -> Uint8Array [0x00, 0xff, 0x10]. An empty string gives
 * an empty array, which is how KAT files write "no plaintext" (`PT = `).
 *
 * @param hex - Hex text, two characters per byte, no "0x" prefix.
 * @returns A new Uint8Array.
 * @throws TypeError if the text has an odd length or non-hex characters.
 */
export function hexToBytes(hex: string): Uint8Array {
  if (!HEX_BYTES_PATTERN.test(hex)) {
    throw new TypeError(`Expected an even number of hex characters, got "${hex}"`);
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  }
  return bytes;
}

/**
 * Formats bytes as an uppercase hex string (the style used by KAT files).
 *
 * @param bytes - The bytes to format.
 * @returns Two uppercase hex characters per byte.
 */
export function bytesToHex(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) {
    text += byte.toString(16).padStart(2, "0");
  }
  return text.toUpperCase();
}
