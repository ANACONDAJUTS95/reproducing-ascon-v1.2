/**
 * The ONE place where the site imports the verified Ascon implementation.
 *
 * Everything comes straight from ../src (TypeScript path alias "@ascon/*",
 * see tsconfig.json and next.config.ts). Nothing is copied or changed:
 * the browser runs exactly the code that passes all 5,317 official KATs.
 */

export { encrypt, decrypt } from "@ascon/aead";
export { asconHash, asconHash256 } from "@ascon/hash";
export {
  ASCON_128_V12,
  ASCON_128A_V12,
  ASCON_HASH_V12,
  ASCON_AEAD128_SP800_232,
  ASCON_HASH256_SP800_232,
  KEY_BYTES,
  NONCE_BYTES,
  TAG_BYTES,
  type AeadVariant,
  type HashVariant,
} from "@ascon/variants";
export { permute, applyRound, rotr64, createState, STATE_LENGTH } from "@ascon/permutation";
export { permuteTuned } from "@ascon/permutation.tuned";
export { constantsForRounds, ROTATIONS, STATE_WORDS, type RoundCount } from "@ascon/constants";
export { bytesToHex, hexToBytes, stateFromHex, stateToHex } from "@ascon/hex";
