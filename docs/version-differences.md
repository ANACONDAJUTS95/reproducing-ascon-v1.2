# Ascon v1.2 vs NIST SP 800-232: what changed, and why the KATs differ

This project implements both:

- **Ascon v1.2**, as described in the paper reproduced by this study
  (C. Dobraunig, M. Eichlseder, F. Mendel, M. Schläffer, *Journal of Cryptology* 34(3), 2021):
  Ascon-128, Ascon-128a and Ascon-Hash.
- **NIST SP 800-232** (August 2025), the standardized version: Ascon-AEAD128 and Ascon-Hash256.

Both versions use **exactly the same permutation** (same S-box, same linear layer, same rotation
amounts, same 12 round constants). In this codebase, both call the single, unchanged
`permute()` in `src/permutation.ts`. Every difference is in how bytes go **into** and **out of**
the permutation's state, and in the starting values. Even so, these small changes mean that **no
output is the same** between the two versions: every ciphertext, tag and hash differs, so the
v1.2 Known-Answer Tests (KATs) cannot be used to check an SP 800-232 implementation, and the
reverse is also true.

## Summary table

| # | Item | Ascon v1.2 | NIST SP 800-232 | Handled in |
|---|---|---|---|---|
| 1 | Byte order of all 64-bit words (key, nonce, AD, PT, CT, tag, hash output) | big-endian | little-endian | `src/version-helpers.ts`: `load64`, `store64` |
| 2 | Padding marker byte after the data | `0x80` | `0x01` | `src/version-helpers.ts`: `pad` |
| 3 | Domain-separation bit (after AD, always applied) | `x4 ^= 1` (lowest bit) | `x4 ^= 0x8000000000000000` (highest bit) | `src/version-helpers.ts`: `applyDomainSeparation` |
| 4 | AEAD variants | Ascon-128 (rate 8, p^6), Ascon-128a (rate 16, p^8) | Ascon-AEAD128 only (rate 16, p^8, i.e. Ascon-128a parameters) | `src/variants.ts` |
| 5 | AEAD initial value (x0) | `80400c0600000000` / `80800c0800000000` | `00001000808c0001` | `src/variants.ts`: `iv` field |
| 6 | Hash initial value (x0) | `00400c0000000100` (Ascon-Hash) | `0000080100cc0002` (Ascon-Hash256) | `src/variants.ts`: `iv` field |
| 7 | Hash initial state (p^12 of IV, 0, 0, 0, 0) | `ee9398aadb67f03d …` | `9b1e5494e934d681 …` | follows from #6; tested in `test/hash.test.ts`, `test/sp800-232.test.ts` |
| — | Permutation, S-box, linear layer, round constants | | **unchanged** | `src/permutation.ts` (not modified) |
| — | Mode structure (init, AD, domain separation, PT, finalization, tag) | | **unchanged** | `src/aead.ts`, `src/hash.ts` (shared by both versions) |

The KAT files also use different input patterns. The v1.2 AEAD files use nonce `00 01 02 …`
and count PT and AD from `00`. The SP 800-232 AEAD file uses nonce `10 11 … 1F`, PT
`20 21 …` and AD `30 31 …`. This is a property of the test files, not of the algorithms, but
it means that even record *Count = n* does not have the same inputs in the two files.

## 1. Byte order (endianness)

**What it means.** The state is made of 64-bit numbers, but messages are bytes. "Endianness" is
the rule for turning 8 bytes into one 64-bit number. Take the bytes `00 01 02 03 04 05 06 07`:

| | Rule | Resulting 64-bit word |
|---|---|---|
| v1.2 | big-endian: first byte is the **most** significant | `0x0001020304050607` |
| SP 800-232 | little-endian: first byte is the **least** significant | `0x0706050403020100` |

The output direction is mirrored: ciphertext, tag and hash words are written back to bytes using
the same rule.

**Why NIST changed it.** Almost all current processors (x86 and most ARM chips) are
little-endian. With little-endian words, an implementation can load 8 message bytes straight into
a 64-bit register without reversing them, which is simpler and faster on the platforms Ascon is
most likely to run on.

**Why the KATs differ.** The very first thing that happens is loading the key and nonce into the
state. With a different byte order, the permutation receives different numbers, so every output
differs, even if nothing else had changed.

**In the code.** `load64` and `store64` in `src/version-helpers.ts` have one `case` per version.
All loading and storing in `src/aead.ts` and `src/hash.ts` goes through them (directly, or through
`xorBlockIntoRate`, `replaceRate` and `extractRate`).

## 2. Padding byte (0x80 vs 0x01)

**What padding is.** Data is processed in fixed-size blocks (8 or 16 bytes). Padding fills the
last block. Both versions use the rule "append a single 1 bit, then 0 bits until the block is
full", and both *always* add padding, even when the data already fills whole blocks. That way,
`AB` and `AB 80 00 …` can never be confused.

**Why the byte differs.** The rule is the same, but "the first bit after the data" lands
somewhere different because the bit order changed together with the byte order:

- In v1.2 (big-endian), the next bit after the data is the **top** bit of the next byte:
  `1000 0000` = `0x80`.
- In SP 800-232 (little-endian), it is the **bottom** bit of the next byte: `0000 0001` = `0x01`.

So this is not really a separate design change. It is the same padding rule expressed in the new
bit order.

**Why the KATs differ.** Every AD block, plaintext block and hash message ends in a padded block,
so the padded block enters the state with a different bit set.

**In the code.** `pad` in `src/version-helpers.ts`.

## 3. Domain-separation bit

**What it is.** After the associated data (AD) has been absorbed, and before the plaintext, one
fixed bit of the hidden part of the state is flipped. This makes the AD phase and the plaintext
phase cryptographically distinct, so bytes can never "move" from AD to plaintext (or back) without
breaking the tag. It is applied **always**, even when the AD is empty.

**Why the bit moved.** Both versions flip "the last bit of the 320-bit state". In v1.2's
big-endian numbering, the last bit is the lowest bit of x4 (`x4 ^= 1`). In SP 800-232's
little-endian numbering, the last bit is the highest bit of x4 (`x4 ^= 0x8000000000000000`).
As with padding, this is the same rule written in the new bit order.

**Why the KATs differ.** A different state bit is flipped before the plaintext is processed, so
the ciphertext and tag differ, even for an empty message.

**In the code.** `applyDomainSeparation` in `src/version-helpers.ts`. In the hi/lo state layout,
v1.2 touches index 9 (x4.lo) and SP 800-232 touches index 8 (x4.hi).

## 4. Only one AEAD variant

v1.2 had two AEAD variants: Ascon-128 (8-byte rate, p^6 between blocks) and Ascon-128a (16-byte
rate, p^8). SP 800-232 standardizes only **Ascon-AEAD128**, which uses the Ascon-128a parameters
(16-byte rate, p^12 / p^8). It is the faster of the two in software. Apart from the four
changes in this document, Ascon-AEAD128 processes data exactly like Ascon-128a, including adding
the key to x2 and x3 during finalization.

**In the code.** `ASCON_AEAD128_SP800_232` in `src/variants.ts`. Input validation
(`isSupportedAeadVariant`) accepts exactly the three supported variants (Ascon-128, Ascon-128a,
Ascon-AEAD128) and rejects mixtures such as "v1.2 conventions with the SP 800-232 IV".

## 5 and 6. New initial values (IVs)

**What the IV is.** Before anything else, x0 is set to a constant IV. It encodes the algorithm's
parameters, so different algorithms (or parameter sets) never start from the same state.

**What changed.** SP 800-232 uses a new IV layout that also includes a unique **algorithm
number** (1 = Ascon-AEAD128, 2 = Ascon-Hash256). That way, every algorithm in the standard starts
from a different state, even when its other parameters happen to match. Reading the IVs byte by
byte in little-endian order (lowest byte first) gives:

| IV | Bytes (lowest first) | Meaning |
|---|---|---|
| `00001000808c0001` (Ascon-AEAD128) | `01 00 8c 80 00 10 00 00` | id 1; a = 12, b = 8; tag length 128 bits; rate 16 bytes |
| `0000080100cc0002` (Ascon-Hash256) | `02 00 cc 00 01 08 00 00` | id 2; a = 12, b = 12; output length 256 bits; rate 8 bytes |

For comparison, the v1.2 IVs list the parameters byte by byte in big-endian order, e.g.
`80 40 0c 06 00 00 00 00` = key 128 bits, rate 64 bits, a = 12, b = 6 for Ascon-128.

This decoding is checked against both SP 800-232 IVs in `test/sp800-232.test.ts`. SP 800-232
itself remains the normative definition of the layout.

**Why the KATs differ.** A different IV means a different state *before* the first permutation
call, so everything after it differs. For the hash, the result is a different fixed initial state
(`9b1e5494e934d681 …` instead of `ee9398aadb67f03d …`).

**In the code.** The `iv` fields in `src/variants.ts`. The IV is a 64-bit number, not a byte
string, so it is loaded the same way for both versions (`parseWordHex`).

## 7. Hashing: same sponge, two descriptions

The two documents describe the hash sponge slightly differently:

- v1.2 (as used in this code): "apply p^12 **between** absorbed blocks; then, to squeeze,
  apply p^12 **before every** 8-byte output".
- SP 800-232: "apply p^12 **after every** absorbed block, including the last; output x0; then
  apply p^12 before each further output".

Written out, both are the same sequence of operations:

```
absorb B1, p, absorb B2, p, ..., absorb Bn, p, out, p, out, p, out, p, out
```

So the hash code in `src/hash.ts` is shared. Only the IV, byte order and padding differ, and
these come from the variant object and the version helpers. Tests count 1 + blocks + 3 permutation
calls for both versions (`Call count` tests).

## Out of scope

SP 800-232 also defines features that this project does **not** implement:

- tag truncation (shorter tags),
- nonce masking (an optional key-derived masking of the nonce),
- Ascon-XOF128 (extendable-output function),
- Ascon-CXOF128 (customizable XOF).

## How this is verified

| Evidence | Where |
|---|---|
| All 1089 + 1089 + 1025 v1.2 KATs pass | `test/kat.test.ts` |
| All 1089 Ascon-AEAD128 and 1025 Ascon-Hash256 KATs pass | `test/sp800-232.test.ts` |
| Same inputs give different ciphertexts and tags in the two versions | `test/cross-version.test.ts` (a) |
| A ciphertext from one version never decrypts under the other | `test/cross-version.test.ts` (b) |
| The two hashes differ, including for the empty message | `test/cross-version.test.ts` (c) |
| Both versions use the one, unchanged permutation (Milestone 1 self-test) | `test/cross-version.test.ts` (d), `test/permutation.test.ts` |
| Each helper's two branches behave as described here | `test/sp800-232.test.ts` ("Version helpers") |
| Full results with environment details | `reports/milestone-3.md` (`npm run report:m3`) |

## Notes for the reproducibility assessment

- The paper's specification (v1.2) is **reproducible as published**: an independent implementation
  written from it matches all 3,203 official v1.2 KATs.
- The NIST standard is **not output-compatible** with the paper's version: no ciphertext, tag or
  hash matches. This is expected and documented: the changes are about representation (byte and
  bit order), plus new IVs. The security-relevant core, the permutation, is identical.
- In practice, a reader who implements "Ascon" from the 2021 paper and tests against SP 800-232
  vectors (or the reverse) will see **every** test fail, even though both implementations may be
  correct. The version must therefore always be stated explicitly when reporting Ascon results.
- In this codebase, four small switch branches (`load64`, `store64`, `pad`,
  `applyDomainSeparation`) plus two new variant definitions with their IVs were needed
  to support the standard. The mode logic is shared, which supports the claim that the two
  versions are structurally the same construction.
