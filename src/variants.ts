/**
 * Parameter sets ("variants") for Ascon.
 *
 * One codebase serves several versions of Ascon. Everything that differs
 * between versions or variants (rate, round numbers, IV, byte order,
 * padding, domain separation) is described here as DATA, or handled by the
 * small version-aware helpers in `version-helpers.ts`. The AEAD and hash
 * code itself is written once and reads these settings.
 *
 * Milestone 2 implements Ascon v1.2 only (J. Cryptology 2021). Milestone 3
 * will add NIST SP 800-232 by extending `AsconVersion` and adding new
 * variant objects, without touching the mode code.
 */

/**
 * Which edition of the Ascon specification to follow.
 * - "v1.2": the CAESAR / NIST LWC final-round version (big-endian words).
 * - Milestone 3 will add "sp800-232" (little-endian, different IVs/padding).
 */
export type AsconVersion = "v1.2";

/** Key length in bytes (128-bit key) for all AEAD variants here. */
export const KEY_BYTES = 16;

/** Nonce length in bytes (128-bit nonce). */
export const NONCE_BYTES = 16;

/** Authentication tag length in bytes (128-bit tag). */
export const TAG_BYTES = 16;

/** Settings for one authenticated-encryption variant. */
export interface AeadVariant {
  /** Human-readable name, e.g. "Ascon-128". */
  readonly name: string;
  /** Specification edition. */
  readonly version: AsconVersion;
  /**
   * "Rate" in bytes: how many bytes of data are absorbed per permutation
   * call. The rate is the first part of the state (x0, or x0 and x1). A
   * bigger rate is faster but leaves less hidden "capacity".
   */
  readonly rateBytes: 8 | 16;
  /** Rounds for initialization and finalization ("p^a"). */
  readonly roundsA: 12;
  /** Rounds between data blocks ("p^b"). */
  readonly roundsB: 6 | 8;
  /** Initial value for x0, as 16 hex characters. */
  readonly iv: string;
}

/** Settings for the hash function. */
export interface HashVariant {
  /** Human-readable name, e.g. "Ascon-Hash". */
  readonly name: string;
  /** Specification edition. */
  readonly version: AsconVersion;
  /** Bytes absorbed / squeezed per permutation call (x0 only). */
  readonly rateBytes: 8;
  /** Rounds used for every permutation call in hashing. */
  readonly rounds: 12;
  /** Initial value for x0, as 16 hex characters. */
  readonly iv: string;
  /** Output (digest) length in bytes. */
  readonly outputBytes: 32;
}

/**
 * Ascon-128 (v1.2): the primary recommendation.
 *
 * The IV is not a random constant: it encodes the parameters byte by byte,
 *   0x80 = key size 128 bits
 *   0x40 = rate 64 bits (8 bytes)
 *   0x0c = a = 12 rounds
 *   0x06 = b = 6 rounds
 *   then zeros.
 * Encoding the parameters into the state means two different variants can
 * never produce related outputs from the same key and nonce.
 */
export const ASCON_128_V12: AeadVariant = Object.freeze({
  name: "Ascon-128",
  version: "v1.2",
  rateBytes: 8,
  roundsA: 12,
  roundsB: 6,
  iv: "80400c0600000000",
});

/**
 * Ascon-128a (v1.2): the faster variant (16-byte rate, 8 middle rounds).
 * IV: 0x80 = 128-bit key, 0x80 = 128-bit rate, 0x0c = 12, 0x08 = 8.
 */
export const ASCON_128A_V12: AeadVariant = Object.freeze({
  name: "Ascon-128a",
  version: "v1.2",
  rateBytes: 16,
  roundsA: 12,
  roundsB: 8,
  iv: "80800c0800000000",
});

/**
 * Ascon-Hash (v1.2) with a 256-bit digest.
 * IV: 0x00 = no key, 0x40 = 64-bit rate, 0x0c = 12 rounds,
 * 0x00 = (a - b) = 0, then 0x00000100 = 256-bit output length.
 */
export const ASCON_HASH_V12: HashVariant = Object.freeze({
  name: "Ascon-Hash",
  version: "v1.2",
  rateBytes: 8,
  rounds: 12,
  iv: "00400c0000000100",
  outputBytes: 32,
});
