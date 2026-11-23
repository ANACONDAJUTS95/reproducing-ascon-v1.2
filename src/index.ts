/**
 * Public entry point of the library.
 *
 * SECURITY NOTE: JavaScript cannot guarantee constant-time execution.
 * This library is for correctness checking and benchmarking only; do not
 * use it to protect real secrets.
 *
 * The internal "...WithPermutation" cores (used by tests to count
 * permutation calls) are deliberately NOT exported here.
 */

export { encrypt, decrypt } from "./aead.js";
export { asconHash } from "./hash.js";
export {
  ASCON_128_V12,
  ASCON_128A_V12,
  ASCON_HASH_V12,
  KEY_BYTES,
  NONCE_BYTES,
  TAG_BYTES,
  type AeadVariant,
  type HashVariant,
  type AsconVersion,
} from "./variants.js";
export { permute } from "./permutation.js";
export { bytesToHex, hexToBytes } from "./hex.js";
