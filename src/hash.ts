/**
 * Ascon hashing with a 256-bit output, one shared sponge for two versions:
 *   - Ascon-Hash    (Ascon v1.2, J. Cryptology 2021)
 *   - Ascon-Hash256 (NIST SP 800-232)
 *
 * Written from the specification in: C. Dobraunig, M. Eichlseder,
 * F. Mendel, M. Schläffer, "Ascon v1.2: Lightweight Authenticated
 * Encryption and Hashing", Journal of Cryptology 34(3), 2021
 * (Specification: hashing, and the hash mode-of-operation figure), and
 * NIST SP 800-232 (Ascon-Hash256).
 *
 * SECURITY NOTE: JavaScript cannot guarantee constant-time execution.
 * This code is for correctness checking and benchmarking only.
 *
 * HOW IT WORKS (a "sponge"):
 *   1. Start from a fixed state: p^12 applied to (IV, 0, 0, 0, 0). For v1.2
 *      this is exactly the Milestone 1 self-test output (ee9398aadb67f03d,
 *      ...); for SP 800-232 it is 9b1e5494e934d681, ...
 *   2. ABSORB: pad the message to 8-byte blocks; XOR each block into x0,
 *      with p^12 between blocks.
 *   3. SQUEEZE: repeat "p^12, then output x0 (8 bytes)" until 32 bytes are
 *      produced.
 * Only x0 (the 8-byte rate) ever touches the message or the output; the
 * other 256 bits (the capacity) stay hidden, which is where the security
 * comes from.
 *
 * TWO DESCRIPTIONS, ONE SEQUENCE: SP 800-232 describes the sponge as
 * "p^12 after EVERY block (including the last); then output x0; then p^12
 * before each further output". The v1.2 description used here is
 * "p^12 BETWEEN blocks; then p^12 before EVERY output". Written out, both
 * are the identical sequence of operations:
 *   absorb B1, p, absorb B2, p, ..., absorb Bn, p, out, p, out, p, out, p, out
 * so one loop serves both versions. Only the IV, byte order and padding
 * byte differ, and those come from the variant and the version helpers.
 */

import { permute } from "./permutation.js";
import { parseWordHex } from "./hex.js";
import { ASCON_HASH_V12, ASCON_HASH256_SP800_232, isSupportedHashVariant, type HashVariant } from "./variants.js";
import { pad, xorBlockIntoRate, extractRate } from "./version-helpers.js";
import type { PermutationFn } from "./aead.js";

/**
 * Computes the 32-byte Ascon-Hash (v1.2) digest of a message.
 *
 * @param message - Bytes to hash (any length, including empty). Not modified.
 * @returns A new 32-byte digest.
 * @throws TypeError if `message` is not a Uint8Array.
 */
export function asconHash(message: Uint8Array): Uint8Array {
  return hashWithPermutation(ASCON_HASH_V12, message, permute);
}

/**
 * Computes the 32-byte Ascon-Hash256 (NIST SP 800-232) digest of a message.
 *
 * Note: this gives a DIFFERENT digest than `asconHash` (v1.2) for the same
 * message, because the IV, byte order and padding differ.
 *
 * @param message - Bytes to hash (any length, including empty). Not modified.
 * @returns A new 32-byte digest.
 * @throws TypeError if `message` is not a Uint8Array.
 */
export function asconHash256(message: Uint8Array): Uint8Array {
  return hashWithPermutation(ASCON_HASH256_SP800_232, message, permute);
}

/**
 * Hash core with an injectable permutation (used by tests to count calls).
 *
 * @internal
 * @param variant - Hash variant settings (ASCON_HASH_V12 or ASCON_HASH256_SP800_232).
 * @param message - Bytes to hash.
 * @param permutation - Permutation to use (defaults to the real `permute`).
 * @returns The digest (`variant.outputBytes` long).
 * @throws TypeError for an unsupported variant or a non-Uint8Array message.
 */
export function hashWithPermutation(
  variant: HashVariant,
  message: Uint8Array,
  permutation: PermutationFn = permute,
): Uint8Array {
  if (!isSupportedHashVariant(variant)) {
    throw new TypeError("variant must be ASCON_HASH_V12 or ASCON_HASH256_SP800_232");
  }
  if (!(message instanceof Uint8Array)) {
    throw new TypeError("message must be a Uint8Array");
  }
  const { version, rateBytes, rounds, outputBytes } = variant;

  // 1. Initial state: x0 = IV, x1..x4 = 0, then p^12. The IV is a 64-bit
  //    NUMBER (not bytes), so it is loaded the same way for both versions.
  const state = new Uint32Array(10);
  const [ivHi, ivLo] = parseWordHex(variant.iv);
  state[0] = ivHi;
  state[1] = ivLo;
  permutation(state, rounds);

  // 2. Absorb. Padding always adds the marker byte (0x80 for v1.2, 0x01 for
  //    SP 800-232; see pad()), so an empty message is still one block.
  const padded = pad(message, rateBytes, version);
  for (let offset = 0; offset < padded.length; offset += rateBytes) {
    xorBlockIntoRate(state, padded, offset, rateBytes, version);
    // p^12 BETWEEN blocks only; the squeeze below starts with p^12 anyway.
    if (offset + rateBytes < padded.length) {
      permutation(state, rounds);
    }
  }

  // 3. Squeeze: p^12, output x0; repeat until we have enough bytes.
  //    (Byte order of the output follows the version, via extractRate.)
  const digest = new Uint8Array(outputBytes);
  for (let offset = 0; offset < outputBytes; offset += rateBytes) {
    permutation(state, rounds);
    extractRate(state, digest, offset, rateBytes, version);
  }

  padded.fill(0);
  state.fill(0);
  return digest;
}
