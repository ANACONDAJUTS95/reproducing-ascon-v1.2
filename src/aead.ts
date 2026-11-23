/**
 * Ascon authenticated encryption (AEAD):
 *   - Ascon-128 and Ascon-128a (Ascon v1.2), and
 *   - Ascon-AEAD128 (NIST SP 800-232),
 * all with ONE shared implementation of the mode.
 *
 * Written from the specification in: C. Dobraunig, M. Eichlseder,
 * F. Mendel, M. Schläffer, "Ascon v1.2: Lightweight Authenticated
 * Encryption and Hashing", Journal of Cryptology 34(3), 2021
 * (Specification: authenticated encryption, with its four phases
 * Initialization / Processing Associated Data / Processing Plaintext and
 * Ciphertext / Finalization, and the AEAD mode-of-operation figure),
 * and NIST SP 800-232 (Ascon-AEAD128).
 *
 * The steps below are the same for both versions. Everything that differs
 * (byte order, padding byte, domain-separation bit) is delegated to the
 * version-aware helpers in version-helpers.ts, and the IV/rate/rounds come
 * from the variant object (variants.ts).
 *
 * ---------------------------------------------------------------------
 * SECURITY NOTE: JavaScript engines cannot guarantee constant-time
 * execution. This code is for correctness checking and benchmarking ONLY.
 * Do not use it to protect real secrets.
 * ---------------------------------------------------------------------
 *
 * WHAT IS AEAD? "Authenticated Encryption with Associated Data" does two
 * jobs at once:
 *   - Encryption: hides the plaintext (confidentiality).
 *   - Authentication: a 16-byte TAG proves that neither the ciphertext nor
 *     the "associated data" (AD) was changed. AD is data that must stay
 *     readable but must not be tampered with, e.g. a packet header.
 *
 * HOW ASCON DOES IT (a "duplex sponge"): the 320-bit state is split into a
 * public-facing "rate" (where data goes in and ciphertext comes out) and
 * a hidden "capacity" (never directly exposed). The permutation p stirs
 * the whole state between blocks. The four phases:
 *
 *   1. Initialization:  load IV, key, nonce; p^a; XOR key in again.
 *   2. Associated data: absorb padded AD blocks, p^b after each.
 *   3. Plaintext:       XOR blocks into the rate; the result IS the ciphertext.
 *   4. Finalization:    XOR key in, p^a, tag = last 128 bits XOR key.
 */

import { permute } from "./permutation.js";
import type { RoundCount } from "./constants.js";
import { parseWordHex } from "./hex.js";
import { KEY_BYTES, NONCE_BYTES, TAG_BYTES, isSupportedAeadVariant, type AeadVariant } from "./variants.js";
import {
  load64,
  store64,
  pad,
  applyDomainSeparation,
  xorBlockIntoRate,
  replaceRate,
  extractRate,
} from "./version-helpers.js";

/**
 * Signature of a permutation function. Normally this is `permute` from
 * permutation.ts; tests can pass a wrapper that counts calls.
 */
export type PermutationFn = (state: Uint32Array, rounds: RoundCount) => void;

/** The 128-bit key as four 32-bit halves: K0.hi, K0.lo, K1.hi, K1.lo. */
type KeyWords = readonly [number, number, number, number];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Encrypts and authenticates a message with Ascon-128, Ascon-128a (v1.2) or
 * Ascon-AEAD128 (NIST SP 800-232).
 *
 * @param variant - ASCON_128_V12, ASCON_128A_V12 or ASCON_AEAD128_SP800_232.
 * @param key - 16-byte secret key.
 * @param nonce - 16-byte nonce. MUST be unique for every encryption under the same key.
 * @param ad - Associated data (authenticated but not encrypted); may be empty.
 * @param plaintext - The message to encrypt; may be empty.
 * @returns A new array: ciphertext (same length as plaintext) followed by the 16-byte tag.
 * @throws TypeError / RangeError for invalid inputs (wrong types or lengths).
 */
export function encrypt(
  variant: AeadVariant,
  key: Uint8Array,
  nonce: Uint8Array,
  ad: Uint8Array,
  plaintext: Uint8Array,
): Uint8Array {
  return encryptWithPermutation(variant, key, nonce, ad, plaintext, permute);
}

/**
 * Verifies and decrypts a message produced by `encrypt`.
 *
 * @param variant - The same variant that was used to encrypt.
 * @param key - 16-byte secret key.
 * @param nonce - The 16-byte nonce used for encryption.
 * @param ad - The same associated data used for encryption.
 * @param ciphertextWithTag - Ciphertext followed by the 16-byte tag (at least 16 bytes).
 * @returns The plaintext as a new array, or `null` if the tag does not verify
 *   (wrong key, nonce, AD, or any modified byte). No plaintext is released on failure.
 * @throws TypeError / RangeError for invalid inputs (wrong types or lengths).
 */
export function decrypt(
  variant: AeadVariant,
  key: Uint8Array,
  nonce: Uint8Array,
  ad: Uint8Array,
  ciphertextWithTag: Uint8Array,
): Uint8Array | null {
  return decryptWithPermutation(variant, key, nonce, ad, ciphertextWithTag, permute);
}

// ---------------------------------------------------------------------------
// Internal cores (exported for tests; NOT re-exported from index.ts)
// ---------------------------------------------------------------------------

/**
 * Encryption core with an injectable permutation.
 *
 * Identical to `encrypt`, except the caller may supply the permutation
 * function. Tests use this to COUNT permutation calls without adding any
 * global counter to permute() itself ("dependency injection").
 *
 * @internal
 * @param variant - AEAD variant settings.
 * @param key - 16-byte key.
 * @param nonce - 16-byte nonce.
 * @param ad - Associated data.
 * @param plaintext - Message to encrypt.
 * @param permutation - Permutation to use (defaults to the real `permute`).
 * @returns Ciphertext followed by the 16-byte tag.
 */
export function encryptWithPermutation(
  variant: AeadVariant,
  key: Uint8Array,
  nonce: Uint8Array,
  ad: Uint8Array,
  plaintext: Uint8Array,
  permutation: PermutationFn = permute,
): Uint8Array {
  validateCommonInputs(variant, key, nonce, ad);
  assertBytes(plaintext, "plaintext");

  const { version, rateBytes, roundsB } = variant;
  const state = new Uint32Array(10);
  const keyWords = loadKeyWords(key, variant);

  // Phases 1-3: identical for encryption and decryption.
  initialize(state, variant, keyWords, nonce, permutation);
  absorbAssociatedData(state, variant, ad, permutation);
  applyDomainSeparation(state, version);

  // Phase 4: plaintext.
  // Pad the plaintext (always adds at least the 0x80 byte; see pad()).
  const paddedPlaintext = pad(plaintext, rateBytes, version);
  const paddedCiphertext = new Uint8Array(paddedPlaintext.length);
  const blockCount = paddedPlaintext.length / rateBytes;

  for (let block = 0; block < blockCount; block++) {
    const offset = block * rateBytes;
    // XOR the plaintext block into the rate. The rate was "keystream"
    // (unpredictable without the key), so rate XOR plaintext is the
    // ciphertext, and it is also the new rate.
    xorBlockIntoRate(state, paddedPlaintext, offset, rateBytes, version);
    extractRate(state, paddedCiphertext, offset, rateBytes, version);
    // Stir the state between blocks, but NOT after the last block:
    // finalization's p^a follows immediately, so another p^b would be
    // wasted work.
    if (block < blockCount - 1) {
      permutation(state, roundsB);
    }
  }

  // The output contains only as many ciphertext bytes as there were
  // plaintext bytes; the bytes produced by the padding are dropped.
  const output = new Uint8Array(plaintext.length + TAG_BYTES);
  output.set(paddedCiphertext.subarray(0, plaintext.length), 0);

  // Phase 5: finalization writes the tag after the ciphertext.
  finalize(state, variant, keyWords, permutation, output, plaintext.length);

  // Hygiene: wipe temporary copies of secret-dependent data.
  paddedPlaintext.fill(0);
  paddedCiphertext.fill(0);
  state.fill(0);
  return output;
}

/**
 * Decryption core with an injectable permutation.
 *
 * @internal
 * @param variant - AEAD variant settings.
 * @param key - 16-byte key.
 * @param nonce - 16-byte nonce.
 * @param ad - Associated data.
 * @param ciphertextWithTag - Ciphertext followed by the 16-byte tag.
 * @param permutation - Permutation to use (defaults to the real `permute`).
 * @returns The plaintext, or null if the tag does not verify.
 */
export function decryptWithPermutation(
  variant: AeadVariant,
  key: Uint8Array,
  nonce: Uint8Array,
  ad: Uint8Array,
  ciphertextWithTag: Uint8Array,
  permutation: PermutationFn = permute,
): Uint8Array | null {
  validateCommonInputs(variant, key, nonce, ad);
  assertBytes(ciphertextWithTag, "ciphertextWithTag");
  if (ciphertextWithTag.length < TAG_BYTES) {
    throw new RangeError(
      `ciphertextWithTag must be at least ${TAG_BYTES} bytes (the tag), got ${ciphertextWithTag.length}`,
    );
  }

  const { version, rateBytes, roundsB } = variant;
  const ciphertextLength = ciphertextWithTag.length - TAG_BYTES;
  // subarray() creates VIEWS that share memory with the caller's array.
  // They are writable, so we are careful to only READ from them here;
  // this way the caller's array is never modified.
  const ciphertext = ciphertextWithTag.subarray(0, ciphertextLength);
  const receivedTag = ciphertextWithTag.subarray(ciphertextLength);

  const state = new Uint32Array(10);
  const keyWords = loadKeyWords(key, variant);

  // Phases 1-3: exactly as in encryption, so both sides reach the same state.
  initialize(state, variant, keyWords, nonce, permutation);
  absorbAssociatedData(state, variant, ad, permutation);
  applyDomainSeparation(state, version);

  // Phase 4: ciphertext.
  const plaintext = new Uint8Array(ciphertextLength);
  const rateBuffer = new Uint8Array(rateBytes);
  const fullBlocks = Math.floor(ciphertextLength / rateBytes);

  for (let block = 0; block < fullBlocks; block++) {
    const offset = block * rateBytes;
    // plaintext = rate XOR ciphertext (undoing the encryption XOR).
    extractRate(state, rateBuffer, 0, rateBytes, version);
    for (let i = 0; i < rateBytes; i++) {
      plaintext[offset + i] = rateBuffer[i]! ^ ciphertext[offset + i]!;
    }
    // WHY REPLACE INSTEAD OF XOR? During encryption the rate became
    // (rate XOR plaintext), which equals the ciphertext block. To end up in
    // exactly the same state as the sender, the receiver simply sets the
    // rate to the ciphertext block. (Doing "rate ^= plaintext" would give
    // the same value; replacing is simpler and is how the spec writes it.)
    replaceRate(state, ciphertext, offset, rateBytes, version);
    permutation(state, roundsB);
  }

  // Last block: 0 .. rateBytes-1 bytes (it may be empty). It is never
  // followed by p^b, matching encryption.
  const lastOffset = fullBlocks * rateBytes;
  const lastLength = ciphertextLength - lastOffset;
  extractRate(state, rateBuffer, 0, rateBytes, version);
  const lastPlaintext = new Uint8Array(lastLength);
  for (let i = 0; i < lastLength; i++) {
    lastPlaintext[i] = rateBuffer[i]! ^ ciphertext[lastOffset + i]!;
  }
  plaintext.set(lastPlaintext, lastOffset);
  // We cannot just "replace" the rate here: only lastLength bytes of
  // ciphertext exist, the rest of the block was padding that the sender
  // XORed in. So we repeat the sender's step exactly: XOR the padded
  // plaintext block (plaintext || 0x80 || 00...) into the rate.
  const paddedLast = pad(lastPlaintext, rateBytes, version);
  xorBlockIntoRate(state, paddedLast, 0, rateBytes, version);

  // Phase 5: compute the tag we EXPECT for this ciphertext.
  const expectedTag = new Uint8Array(TAG_BYTES);
  finalize(state, variant, keyWords, permutation, expectedTag, 0);

  // Compare tags WITHOUT an early exit. A normal comparison stops at the
  // first different byte, so it takes longer the more leading bytes are
  // correct; an attacker who can time it could guess the tag byte by byte.
  // Instead we OR together the XOR of every byte pair (any difference
  // leaves a 1 bit somewhere) and check the result once at the end.
  // (JavaScript cannot fully guarantee constant time; see file header.)
  let difference = 0;
  for (let i = 0; i < TAG_BYTES; i++) {
    difference |= expectedTag[i]! ^ receivedTag[i]!;
  }

  // Hygiene: wipe temporaries.
  rateBuffer.fill(0);
  lastPlaintext.fill(0);
  paddedLast.fill(0);
  expectedTag.fill(0);
  state.fill(0);

  if (difference !== 0) {
    // WHY NO PLAINTEXT ON FAILURE? A failed tag means the message was
    // forged or corrupted. Releasing even part of the decrypted bytes would
    // let an attacker learn things from modified ciphertexts (and
    // applications might act on unauthenticated data). So the buffer is
    // zeroed and nothing is returned.
    plaintext.fill(0);
    return null;
  }
  return plaintext;
}

// ---------------------------------------------------------------------------
// The phases
// ---------------------------------------------------------------------------

/**
 * Phase 1: Initialization.
 *
 * State = IV || K || N, then p^a, then XOR the key into the last 128 bits.
 * The IV encodes the variant parameters; the key and nonce make the
 * starting state unique per (key, nonce). XORing the key in again after
 * p^a means that even someone who somehow recovered this internal state
 * could not run p^a backwards to get the key.
 *
 * @param state - Fresh state (modified in place).
 * @param variant - AEAD variant settings.
 * @param keyWords - The key as 32-bit halves.
 * @param nonce - 16-byte nonce.
 * @param permutation - Permutation to use.
 */
function initialize(
  state: Uint32Array,
  variant: AeadVariant,
  keyWords: KeyWords,
  nonce: Uint8Array,
  permutation: PermutationFn,
): void {
  const [ivHi, ivLo] = parseWordHex(variant.iv);
  const [n0Hi, n0Lo] = load64(nonce, 0, variant.version);
  const [n1Hi, n1Lo] = load64(nonce, 8, variant.version);
  const [k0Hi, k0Lo, k1Hi, k1Lo] = keyWords;

  state[0] = ivHi; // x0 = IV
  state[1] = ivLo;
  state[2] = k0Hi; // x1 = K0
  state[3] = k0Lo;
  state[4] = k1Hi; // x2 = K1
  state[5] = k1Lo;
  state[6] = n0Hi; // x3 = N0
  state[7] = n0Lo;
  state[8] = n1Hi; // x4 = N1
  state[9] = n1Lo;

  permutation(state, variant.roundsA);

  // x3 ^= K0; x4 ^= K1
  state[6] = (state[6]! ^ k0Hi) >>> 0;
  state[7] = (state[7]! ^ k0Lo) >>> 0;
  state[8] = (state[8]! ^ k1Hi) >>> 0;
  state[9] = (state[9]! ^ k1Lo) >>> 0;
}

/**
 * Phase 2: Processing associated data.
 *
 * Each padded AD block is XORed into the rate, followed by p^b. If the AD
 * is EMPTY, this phase is skipped entirely: no padding block and no
 * permutation call. (That is what makes short messages with no AD cheap.)
 *
 * @param state - State after initialization (modified in place).
 * @param variant - AEAD variant settings.
 * @param ad - Associated data.
 * @param permutation - Permutation to use.
 */
function absorbAssociatedData(
  state: Uint32Array,
  variant: AeadVariant,
  ad: Uint8Array,
  permutation: PermutationFn,
): void {
  if (ad.length === 0) {
    return;
  }
  const { version, rateBytes, roundsB } = variant;
  const paddedAd = pad(ad, rateBytes, version);
  for (let offset = 0; offset < paddedAd.length; offset += rateBytes) {
    xorBlockIntoRate(state, paddedAd, offset, rateBytes, version);
    permutation(state, roundsB);
  }
}

/**
 * Phase 5: Finalization. Writes the 16-byte tag into `out` at `offset`.
 *
 * The key is XORed into the capacity words directly after the rate
 * (x1, x2 for Ascon-128; x2, x3 for Ascon-128a), then p^a runs, and the
 * tag is the last 128 bits of the state (x3, x4) XOR the key. Mixing the
 * secret key in here is what makes the tag impossible to compute without
 * knowing the key.
 *
 * @param state - State after the plaintext/ciphertext phase (modified).
 * @param variant - AEAD variant settings.
 * @param keyWords - The key as 32-bit halves.
 * @param permutation - Permutation to use.
 * @param out - Where to write the tag.
 * @param offset - Index of the first tag byte in `out`.
 */
function finalize(
  state: Uint32Array,
  variant: AeadVariant,
  keyWords: KeyWords,
  permutation: PermutationFn,
  out: Uint8Array,
  offset: number,
): void {
  const [k0Hi, k0Lo, k1Hi, k1Lo] = keyWords;
  // First capacity word: x1 for rate 8 (one rate word), x2 for rate 16.
  const firstWord = variant.rateBytes / 8;
  const a = 2 * firstWord;
  const b = 2 * (firstWord + 1);
  state[a] = (state[a]! ^ k0Hi) >>> 0;
  state[a + 1] = (state[a + 1]! ^ k0Lo) >>> 0;
  state[b] = (state[b]! ^ k1Hi) >>> 0;
  state[b + 1] = (state[b + 1]! ^ k1Lo) >>> 0;

  permutation(state, variant.roundsA);

  // tag = (x3 ^ K0) || (x4 ^ K1)
  store64((state[6]! ^ k0Hi) >>> 0, (state[7]! ^ k0Lo) >>> 0, out, offset, variant.version);
  store64((state[8]! ^ k1Hi) >>> 0, (state[9]! ^ k1Lo) >>> 0, out, offset + 8, variant.version);
}

// ---------------------------------------------------------------------------
// Validation and small helpers
// ---------------------------------------------------------------------------

/**
 * Reads the 16-byte key as two 64-bit words K0, K1 (as 32-bit halves).
 *
 * @param key - 16-byte key.
 * @param variant - Variant (its version decides the byte order).
 * @returns [K0.hi, K0.lo, K1.hi, K1.lo].
 */
function loadKeyWords(key: Uint8Array, variant: AeadVariant): KeyWords {
  const [k0Hi, k0Lo] = load64(key, 0, variant.version);
  const [k1Hi, k1Lo] = load64(key, 8, variant.version);
  return [k0Hi, k0Lo, k1Hi, k1Lo];
}

/**
 * Throws a TypeError if a value is not a Uint8Array.
 *
 * @param value - The value to check.
 * @param name - Parameter name for the error message.
 */
function assertBytes(value: unknown, name: string): asserts value is Uint8Array {
  if (!(value instanceof Uint8Array)) {
    throw new TypeError(`${name} must be a Uint8Array`);
  }
}

/**
 * Validates the variant, key, nonce and associated data.
 *
 * @param variant - AEAD variant settings.
 * @param key - Must be a 16-byte Uint8Array.
 * @param nonce - Must be a 16-byte Uint8Array.
 * @param ad - Must be a Uint8Array (any length).
 * @throws TypeError / RangeError with a clear message on invalid input.
 */
function validateCommonInputs(variant: AeadVariant, key: Uint8Array, nonce: Uint8Array, ad: Uint8Array): void {
  // Only the exact supported parameter sets are accepted. A hand-made mix
  // (e.g. v1.2 byte order with the SP 800-232 IV) matches no standard.
  if (!isSupportedAeadVariant(variant)) {
    throw new TypeError(
      "variant must be one of the supported Ascon AEAD variants: ASCON_128_V12, ASCON_128A_V12 or ASCON_AEAD128_SP800_232",
    );
  }
  assertBytes(key, "key");
  assertBytes(nonce, "nonce");
  assertBytes(ad, "ad");
  if (key.length !== KEY_BYTES) {
    throw new RangeError(`key must be ${KEY_BYTES} bytes, got ${key.length}`);
  }
  if (nonce.length !== NONCE_BYTES) {
    throw new RangeError(`nonce must be ${NONCE_BYTES} bytes, got ${nonce.length}`);
  }
}
