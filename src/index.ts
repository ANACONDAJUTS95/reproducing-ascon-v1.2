/**
 * Public entry point of the library.
 *
 * SECURITY NOTE: JavaScript cannot guarantee constant-time execution.
 * This library is for correctness checking and benchmarking only; do not
 * use it to protect real secrets.
 *
 * Supported algorithms:
 *   - Ascon v1.2:       Ascon-128, Ascon-128a (encrypt/decrypt), Ascon-Hash (asconHash)
 *   - NIST SP 800-232:  Ascon-AEAD128 (encrypt/decrypt), Ascon-Hash256 (asconHash256)
 *
 * The internal "...WithPermutation" cores (used by tests to count
 * permutation calls) are deliberately NOT exported here.
 */

export { encrypt, decrypt } from "./aead.js";
export { asconHash, asconHash256 } from "./hash.js";
export {
  ASCON_128_V12,
  ASCON_128A_V12,
  ASCON_HASH_V12,
  ASCON_AEAD128_SP800_232,
  ASCON_HASH256_SP800_232,
  SUPPORTED_AEAD_VARIANTS,
  SUPPORTED_HASH_VARIANTS,
  KEY_BYTES,
  NONCE_BYTES,
  TAG_BYTES,
  type AeadVariant,
  type HashVariant,
  type AsconVersion,
} from "./variants.js";
export { permute } from "./permutation.js";
export { bytesToHex, hexToBytes } from "./hex.js";
