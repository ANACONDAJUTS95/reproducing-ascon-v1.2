/**
 * Small helpers whose behavior depends on the Ascon VERSION:
 * byte order (load64 / store64), padding, and domain separation.
 *
 * Each helper has a `switch (version)` with one branch per supported
 * version. Milestone 3 (NIST SP 800-232) only needs to add a new `case` to
 * each switch; the AEAD and hash code does not change. TypeScript checks
 * that every version is handled (see `unsupportedVersion`).
 *
 * State layout reminder (see permutation.ts): the state is a
 * Uint32Array(10) = [x0.hi, x0.lo, x1.hi, x1.lo, ..., x4.hi, x4.lo].
 * Word number w therefore lives at indices 2*w (hi) and 2*w + 1 (lo).
 */

import type { AsconVersion } from "./variants.js";

/**
 * Called when a version has no branch in a switch.
 *
 * The parameter type `never` makes TypeScript report a compile error if a
 * new version is added to `AsconVersion` but a helper forgets to handle it.
 *
 * @param version - The unhandled version (only reachable at runtime from untyped JS).
 * @throws Error always.
 */
function unsupportedVersion(version: never): never {
  throw new Error(`Unsupported Ascon version: ${String(version)}`);
}

/**
 * Reads 8 bytes as one 64-bit word, returned as [hi, lo] 32-bit halves.
 *
 * v1.2 uses BIG-ENDIAN order: the first byte is the most significant.
 * Example: bytes 01 02 03 04 05 06 07 08 -> hi = 0x01020304, lo = 0x05060708.
 *
 * @param bytes - Source bytes.
 * @param offset - Index of the first of the 8 bytes.
 * @param version - Specification edition (decides the byte order).
 * @returns The word as [hi, lo], both unsigned 32-bit numbers.
 * @throws RangeError if fewer than 8 bytes are available at `offset`.
 */
export function load64(bytes: Uint8Array, offset: number, version: AsconVersion): [number, number] {
  if (offset < 0 || offset + 8 > bytes.length) {
    throw new RangeError(`load64 needs 8 bytes at offset ${offset}, array has ${bytes.length}`);
  }
  switch (version) {
    case "v1.2": {
      const hi = ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0;
      const lo = ((bytes[offset + 4]! << 24) | (bytes[offset + 5]! << 16) | (bytes[offset + 6]! << 8) | bytes[offset + 7]!) >>> 0;
      return [hi, lo];
    }
    default:
      return unsupportedVersion(version);
  }
}

/**
 * Writes one 64-bit word (given as hi/lo halves) as 8 bytes.
 *
 * v1.2 uses BIG-ENDIAN order (most significant byte first), the mirror
 * image of `load64`.
 *
 * @param hi - Upper 32 bits of the word.
 * @param lo - Lower 32 bits of the word.
 * @param out - Destination array (modified).
 * @param offset - Index where the first byte goes.
 * @param version - Specification edition (decides the byte order).
 * @throws RangeError if fewer than 8 bytes of room are available at `offset`.
 */
export function store64(hi: number, lo: number, out: Uint8Array, offset: number, version: AsconVersion): void {
  if (offset < 0 || offset + 8 > out.length) {
    throw new RangeError(`store64 needs 8 bytes at offset ${offset}, array has ${out.length}`);
  }
  switch (version) {
    case "v1.2": {
      out[offset] = hi >>> 24;
      out[offset + 1] = (hi >>> 16) & 0xff;
      out[offset + 2] = (hi >>> 8) & 0xff;
      out[offset + 3] = hi & 0xff;
      out[offset + 4] = lo >>> 24;
      out[offset + 5] = (lo >>> 16) & 0xff;
      out[offset + 6] = (lo >>> 8) & 0xff;
      out[offset + 7] = lo & 0xff;
      return;
    }
    default:
      return unsupportedVersion(version);
  }
}

/**
 * Pads data to a whole number of blocks: data || 0x80 || 00 ... 00.
 *
 * WHY PADDING ALWAYS ADDS AT LEAST ONE BYTE: if we only padded when the
 * data was "too short", the messages "AB" and "AB 80" (or "AB 00") could
 * end up as the same padded block, and an attacker could swap one for the
 * other without changing the tag. By ALWAYS appending the 0x80 marker
 * byte, every input has a unique padded form: the last 0x80 shows exactly
 * where the real data ends. So when the data already fills whole blocks,
 * a full extra block (0x80 00 ... 00) is added, and empty data becomes one
 * block of just 0x80 00 ... 00.
 *
 * (In the paper, this is the "pad with a single 1 bit followed by zeros"
 * rule; 0x80 is the byte 1000 0000.)
 *
 * The input array is never modified: a new array is returned.
 *
 * @param data - The bytes to pad.
 * @param rateBytes - Block size in bytes (8 or 16).
 * @param version - Specification edition (decides the padding byte and position).
 * @returns A new array whose length is the next multiple of `rateBytes` above data.length.
 */
export function pad(data: Uint8Array, rateBytes: number, version: AsconVersion): Uint8Array {
  switch (version) {
    case "v1.2": {
      const fullBlocks = Math.floor(data.length / rateBytes);
      const padded = new Uint8Array((fullBlocks + 1) * rateBytes);
      padded.set(data, 0);
      padded[data.length] = 0x80;
      return padded;
    }
    default:
      return unsupportedVersion(version);
  }
}

/**
 * Domain separation between associated data and plaintext.
 *
 * WHY IT EXISTS: associated data (AD) and plaintext are absorbed in the
 * same way, one block at a time. Without a marker in between, the split
 * "AD = X, plaintext = Y" could be confused with a different split of the
 * same bytes. Flipping one fixed bit of the hidden part of the state
 * (the last bit of x4) after the AD phase makes the two phases
 * cryptographically distinct, so data can never "move" from one phase to
 * the other without breaking the tag. It is applied ALWAYS, even if the
 * AD is empty.
 *
 * v1.2: x4 ^= 1 (the least significant bit of x4, which lives in x4.lo,
 * state index 9).
 *
 * @param state - The Ascon state (modified in place).
 * @param version - Specification edition (decides which bit is flipped).
 */
export function applyDomainSeparation(state: Uint32Array, version: AsconVersion): void {
  switch (version) {
    case "v1.2": {
      state[9] = (state[9]! ^ 1) >>> 0;
      return;
    }
    default:
      return unsupportedVersion(version);
  }
}

/**
 * XORs one block of data into the rate part of the state.
 *
 * The rate is the first `rateBytes / 8` words (x0, or x0 and x1). This is
 * how data is "absorbed" into the state.
 *
 * @param state - The Ascon state (modified in place).
 * @param block - Source bytes.
 * @param offset - Where the block starts in `block`.
 * @param rateBytes - Block size (8 or 16).
 * @param version - Specification edition (byte order).
 */
export function xorBlockIntoRate(
  state: Uint32Array,
  block: Uint8Array,
  offset: number,
  rateBytes: number,
  version: AsconVersion,
): void {
  for (let word = 0; word < rateBytes / 8; word++) {
    const [hi, lo] = load64(block, offset + 8 * word, version);
    state[2 * word] = (state[2 * word]! ^ hi) >>> 0;
    state[2 * word + 1] = (state[2 * word + 1]! ^ lo) >>> 0;
  }
}

/**
 * REPLACES the rate part of the state with one block of data (no XOR).
 *
 * Used by decryption for full ciphertext blocks; see aead.ts for why.
 *
 * @param state - The Ascon state (modified in place).
 * @param block - Source bytes.
 * @param offset - Where the block starts in `block`.
 * @param rateBytes - Block size (8 or 16).
 * @param version - Specification edition (byte order).
 */
export function replaceRate(
  state: Uint32Array,
  block: Uint8Array,
  offset: number,
  rateBytes: number,
  version: AsconVersion,
): void {
  for (let word = 0; word < rateBytes / 8; word++) {
    const [hi, lo] = load64(block, offset + 8 * word, version);
    state[2 * word] = hi;
    state[2 * word + 1] = lo;
  }
}

/**
 * Copies the rate part of the state out as bytes ("squeezing").
 *
 * @param state - The Ascon state (not modified).
 * @param out - Destination array (modified).
 * @param offset - Where to write in `out`.
 * @param rateBytes - Number of bytes to write (8 or 16).
 * @param version - Specification edition (byte order).
 */
export function extractRate(
  state: Uint32Array,
  out: Uint8Array,
  offset: number,
  rateBytes: number,
  version: AsconVersion,
): void {
  for (let word = 0; word < rateBytes / 8; word++) {
    store64(state[2 * word]!, state[2 * word + 1]!, out, offset + 8 * word, version);
  }
}
