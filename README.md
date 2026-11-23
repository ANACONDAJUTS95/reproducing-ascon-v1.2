# ascon-ts-reproduction

An independent TypeScript implementation of the **Ascon v1.2 permutation**, written from the
specification in the Journal of Cryptology paper. This repository is part of a **CSC766M Track 3
reproduction study**. The goal is to rebuild Ascon from the published description alone (without
porting the reference C code or existing libraries) and to check that it gives the same results
as the paper.

## Paper

[1] C. Dobraunig, M. Eichlseder, F. Mendel, and M. Schläffer, "Ascon v1.2: Lightweight
authenticated encryption and hashing," *Journal of Cryptology*, vol. 34, no. 3, Art. no. 33,
2021, doi: 10.1007/s00145-021-09398-9.

## Milestone 1: the permutation p^r

This milestone covers **only the core permutation** `p^r` (r = 6, 8, 12). It does not yet
include encryption, decryption, or hashing modes.

| Piece | What it is |
| --- | --- |
| State | Five 64-bit words `x0..x4` (320 bits); `x0` is the most significant word |
| Round step 1 | Constant addition: `x2 ^= c_i` |
| Round step 2 | 5-bit S-box applied bitsliced to all 64 columns |
| Round step 3 | Linear layer: `xi ^= rotr(xi, a) ^ rotr(xi, b)` with per-word rotation amounts |
| Round counts | `p^r` uses the **last** `r` of the 12 round constants |

Two implementations are included:

- **`src/permutation.ts`** is the main implementation. Each 64-bit word is stored as two unsigned
  32-bit halves in a `Uint32Array(10)`, because JavaScript bitwise operators work on 32 bits.
- **`src/permutation.bigint.ts`** is a simple, slow BigInt reference that follows the spec line by
  line. It is used only to cross-check the main implementation.

> **Security note:** JavaScript cannot guarantee constant-time execution. This code is for
> correctness checking and benchmarking only. Do not use it to protect real secrets.

### Project layout

```
src/
  constants.ts           round constants, rotation amounts, round-count helpers
  permutation.ts         main implementation (32-bit hi/lo halves)
  permutation.bigint.ts  BigInt reference implementation (cross-checking only)
  hex.ts                 parse/print 64-bit words as 16-char hex
test/
  permutation.test.ts    vitest test suite
scripts/
  selftest.ts            prints the paper self-test as a table
```

## Install and run

Requires Node.js 22.12+ (or 24+), which is what Vitest 5 needs.

```bash
npm install          # install dev dependencies (typescript, vitest, tsx)
npm test             # run the test suite
npm run selftest     # print the paper self-test table
npm run typecheck    # TypeScript strict-mode check, no output files
npm run build        # compile to dist/
```

### What the tests check

1. Paper self-test passes for the Uint32 hi/lo implementation.
2. Paper self-test passes for the BigInt reference implementation.
3. 1,000 random 320-bit states give identical outputs from both implementations, for p^6, p^8 and
   p^12 (seeded random generator, so every run uses the same inputs).
4. `rotr64` on 32-bit halves matches the BigInt rotate for every rotation amount Ascon uses
   (1, 6, 7, 10, 17, 19, 28, 39, 41, 61).
5. Round counts: p^6 and p^8 use the last 6 / 8 constants, and p^12 equals "the rounds for the
   first 4 constants, followed by p^8".

## Expected self-test output

Input: the Ascon-Hash IV followed by 256 zero bits. Apply p^12.

```
Ascon v1.2 permutation self-test: p^12(Ascon-Hash IV || 0^256)

| word | input            | expected (paper) | uint32 hi/lo     | bigint ref       | match |
|------|------------------|------------------|------------------|------------------|-------|
| x0   | 00400c0000000100 | ee9398aadb67f03d | ee9398aadb67f03d | ee9398aadb67f03d | yes   |
| x1   | 0000000000000000 | 8bb21831c60f1002 | 8bb21831c60f1002 | 8bb21831c60f1002 | yes   |
| x2   | 0000000000000000 | b48a92db98d5da62 | b48a92db98d5da62 | b48a92db98d5da62 | yes   |
| x3   | 0000000000000000 | 43189921b8f8e3e8 | 43189921b8f8e3e8 | 43189921b8f8e3e8 | yes   |
| x4   | 0000000000000000 | 348fa5c9d525e140 | 348fa5c9d525e140 | 348fa5c9d525e140 | yes   |

PASS: 5/5 words match in both implementations.
```

## Roadmap

1. Ascon v1.2 permutation p^r ✅
2. Ascon-128 / Ascon-128a AEAD (v1.2) + official KATs
3. NIST SP 800-232 Ascon-AEAD128 mode + KATs
4. Benchmarks vs the ascon-c C code and Node's AES-GCM / ChaCha20-Poly1305

## Environment

Fill in when recording results:

| Item | Value |
| --- | --- |
| CPU | _TBD_ |
| OS | _TBD_ |
| Node.js version | _TBD_ |
| Commit hash | _TBD_ |
