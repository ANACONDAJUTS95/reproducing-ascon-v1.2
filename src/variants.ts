/**
 * Parameter sets ("variants") for Ascon.
 *
 * One codebase serves several versions of Ascon. Everything that differs
 * between versions or variants (rate, round numbers, IV, byte order,
 * padding, domain separation) is described here as DATA, or handled by the
 * small version-aware helpers in `version-helpers.ts`. The AEAD and hash
 * code itself is written once and reads these settings.
 *
 * Two specification editions are supported side by side:
 *   - Ascon v1.2 (J. Cryptology 2021): Ascon-128, Ascon-128a, Ascon-Hash.
 *   - NIST SP 800-232 (August 2025): Ascon-AEAD128, Ascon-Hash256.
 * The permutation is identical in both; see docs/version-differences.md
 * for every difference and where it is handled.
 */

/**
 * Which edition of the Ascon specification to follow.
 * - "v1.2": the CAESAR / NIST LWC final-round version (big-endian words).
 * - "sp800-232": the NIST standard (little-endian words, new IVs, padding
 *   byte 0x01, domain-separation bit at the top of x4).
 */
export type AsconVersion = "v1.2" | "sp800-232";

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

/**
 * Ascon-AEAD128 (NIST SP 800-232): the standardized AEAD.
 *
 * Its parameters are those of Ascon-128a (16-byte rate, p^12 / p^8), but
 * it uses the SP 800-232 conventions (little-endian, 0x01 padding, top-bit
 * domain separation) and a NEW IV.
 *
 * WHY A NEW IV? The IV still encodes the parameters, but in a new layout
 * that also includes a unique ALGORITHM NUMBER, so that every algorithm in
 * the standard (AEAD, hash, XOFs) starts from a different state even if the
 * other parameters coincide. Reading the IV 0x00001000808c0001 byte by byte
 * in little-endian order (lowest byte first) gives:
 *   01        algorithm number 1 (Ascon-AEAD128)
 *   00        (zero)
 *   8c        rounds: a = 0xc = 12 (low nibble), b = 0x8 = 8 (high nibble)
 *   80 00     tag length 0x0080 = 128 bits
 *   10        rate 0x10 = 16 bytes
 *   00 00     (zero)
 * This decoding is consistent with both SP 800-232 IVs used here (see
 * test/sp800-232.test.ts); SP 800-232 itself is the normative definition.
 */
export const ASCON_AEAD128_SP800_232: AeadVariant = Object.freeze({
  name: "Ascon-AEAD128",
  version: "sp800-232",
  rateBytes: 16,
  roundsA: 12,
  roundsB: 8,
  iv: "00001000808c0001",
});

/**
 * Ascon-Hash256 (NIST SP 800-232), 256-bit digest.
 *
 * IV 0x0000080100cc0002 read little-endian, lowest byte first:
 *   02        algorithm number 2 (Ascon-Hash256)
 *   00        (zero)
 *   cc        rounds: 12 and 12
 *   00 01     output length 0x0100 = 256 bits
 *   08        rate 8 bytes
 *   00 00     (zero)
 */
export const ASCON_HASH256_SP800_232: HashVariant = Object.freeze({
  name: "Ascon-Hash256",
  version: "sp800-232",
  rateBytes: 8,
  rounds: 12,
  iv: "0000080100cc0002",
  outputBytes: 32,
});

/** The AEAD variants this library accepts, and no others. */
export const SUPPORTED_AEAD_VARIANTS: readonly AeadVariant[] = Object.freeze([
  ASCON_128_V12,
  ASCON_128A_V12,
  ASCON_AEAD128_SP800_232,
]);

/** The hash variants this library accepts, and no others. */
export const SUPPORTED_HASH_VARIANTS: readonly HashVariant[] = Object.freeze([ASCON_HASH_V12, ASCON_HASH256_SP800_232]);

/**
 * Checks whether a value is exactly one of the supported AEAD variants.
 *
 * Every field must match one of SUPPORTED_AEAD_VARIANTS. This rejects
 * invented mixtures such as "v1.2 conventions with the SP 800-232 IV",
 * which would produce ciphertexts that match no standard.
 *
 * @param variant - The value to check (may come from untyped code).
 * @returns True if it equals ASCON_128_V12, ASCON_128A_V12 or ASCON_AEAD128_SP800_232.
 */
export function isSupportedAeadVariant(variant: unknown): variant is AeadVariant {
  if (variant === null || typeof variant !== "object") {
    return false;
  }
  const candidate = variant as Record<string, unknown>;
  return SUPPORTED_AEAD_VARIANTS.some(
    (supported) =>
      candidate["name"] === supported.name &&
      candidate["version"] === supported.version &&
      candidate["rateBytes"] === supported.rateBytes &&
      candidate["roundsA"] === supported.roundsA &&
      candidate["roundsB"] === supported.roundsB &&
      candidate["iv"] === supported.iv,
  );
}

/**
 * Checks whether a value is exactly one of the supported hash variants.
 *
 * @param variant - The value to check.
 * @returns True if it equals ASCON_HASH_V12 or ASCON_HASH256_SP800_232.
 */
export function isSupportedHashVariant(variant: unknown): variant is HashVariant {
  if (variant === null || typeof variant !== "object") {
    return false;
  }
  const candidate = variant as Record<string, unknown>;
  return SUPPORTED_HASH_VARIANTS.some(
    (supported) =>
      candidate["name"] === supported.name &&
      candidate["version"] === supported.version &&
      candidate["rateBytes"] === supported.rateBytes &&
      candidate["rounds"] === supported.rounds &&
      candidate["iv"] === supported.iv &&
      candidate["outputBytes"] === supported.outputBytes,
  );
}
