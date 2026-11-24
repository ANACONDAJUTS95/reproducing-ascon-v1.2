# ascon-ts-reproduction

An independent TypeScript implementation of **Ascon v1.2** (the permutation, the Ascon-128 and
Ascon-128a authenticated ciphers, and Ascon-Hash), written from the specification in the Journal
of Cryptology paper. This repository is part of a **CSC766M Track 3 reproduction study**. The goal
is to rebuild Ascon from the published description alone (without porting the reference C code or
existing libraries) and to check that it gives the same results as the paper and the official
Known-Answer Tests (KATs).

As an extension, the same codebase also implements the **NIST SP 800-232** (August 2025) standard
versions, **Ascon-AEAD128** and **Ascon-Hash256**, which differ from v1.2 in byte order, padding,
domain separation and IVs (see [`docs/version-differences.md`](docs/version-differences.md)).

## Paper

[1] C. Dobraunig, M. Eichlseder, F. Mendel, and M. Schläffer, "Ascon v1.2: Lightweight
authenticated encryption and hashing," *Journal of Cryptology*, vol. 34, no. 3, Art. no. 33,
2021, doi: 10.1007/s00145-021-09398-9.

> **Security note:** JavaScript cannot guarantee constant-time execution. This code is for
> correctness checking and benchmarking only. Do not use it to protect real secrets.

## Milestone 1: the permutation p^r

The core permutation `p^r` (r = 6, 8, 12).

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

## Milestone 2: Ascon-128 / Ascon-128a AEAD and Ascon-Hash (v1.2)

| Variant | Rate | p^a / p^b | IV (x0) |
| --- | --- | --- | --- |
| Ascon-128 | 8 bytes | p^12 / p^6 | `80400c0600000000` |
| Ascon-128a | 16 bytes | p^12 / p^8 | `80800c0800000000` |
| Ascon-Hash | 8 bytes | p^12 | `00400c0000000100` |

The mode code (`src/aead.ts`, `src/hash.ts`) is written once. Everything that differs between
specification versions (byte order, padding, domain separation) lives in small version-aware
helpers in `src/version-helpers.ts`, and the parameters live in `src/variants.ts`. NIST SP 800-232
(Milestone 3) adds one branch to each helper instead of a second copy of the mode.

### Usage

```ts
import { encrypt, decrypt, asconHash, ASCON_128_V12, bytesToHex, hexToBytes } from "./src/index.js";

const key = hexToBytes("000102030405060708090A0B0C0D0E0F");   // 16 bytes
const nonce = hexToBytes("000102030405060708090A0B0C0D0E0F"); // 16 bytes, never reuse with the same key
const ad = new TextEncoder().encode("header v1");             // authenticated, not encrypted
const plaintext = new TextEncoder().encode("hello ascon");

// Encrypt: returns ciphertext || 16-byte tag
const sealed = encrypt(ASCON_128_V12, key, nonce, ad, plaintext);
console.log(bytesToHex(sealed));
// 3D22014744C087603E5F0552C8D19468881A7C5C521FE6571D905C

// Decrypt: returns the plaintext, or null if anything was modified
const opened = decrypt(ASCON_128_V12, key, nonce, ad, sealed);
console.log(opened === null ? "REJECTED" : new TextDecoder().decode(opened)); // hello ascon

sealed[0] ^= 1;                                          // flip one bit
console.log(decrypt(ASCON_128_V12, key, nonce, ad, sealed)); // null

// Hash: 32-byte digest
console.log(bytesToHex(asconHash(new TextEncoder().encode("abc"))));
// D37FE9F1D10DBCFAD8408A6804DBE91124A8912693322BB23EC1701E19E3FD51
```

Use `ASCON_128A_V12` instead of `ASCON_128_V12` for Ascon-128a. All inputs are `Uint8Array`; keys
and nonces must be 16 bytes, and inputs are never modified.

### KAT results

Official KAT files from `ascon/ascon-c` tag `v1.2.8` (provenance and checksums in
`test/kat/v1.2/SOURCE.md`; verify with `npm run kat:verify`). Every record is its own test.

| Variant | Records | Passed | Failed |
| --- | --- | --- | --- |
| Ascon-128 | 1089 | 1089 | 0 |
| Ascon-128a | 1089 | 1089 | 0 |
| Ascon-Hash | 1025 | 1025 | 0 |

AEAD records check both directions: `encrypt` must produce `CT` and `decrypt(CT)` must return `PT`.
The full report, with tamper, round-trip, boundary and permutation-call results, is in
`reports/milestone-2.md` (regenerate with `npm run report:m2`).

**Permutation calls (claim from the paper):** with empty associated data, encrypting a message
shorter than the rate takes exactly two p^12 calls and no p^b calls. The tests measure this by
passing a counting permutation into the internal mode code, without any counter inside `permute()`.

## Milestone 3: NIST SP 800-232 (Ascon-AEAD128 and Ascon-Hash256)

| Variant | Specification | Rate | p^a / p^b | IV (x0) |
| --- | --- | --- | --- | --- |
| Ascon-AEAD128 | NIST SP 800-232 | 16 bytes | p^12 / p^8 | `00001000808c0001` |
| Ascon-Hash256 | NIST SP 800-232 | 8 bytes | p^12 | `0000080100cc0002` |

The permutation is identical to v1.2 (`src/permutation.ts` is unchanged). SP 800-232 differs in
byte order (little-endian), padding byte (`0x01` instead of `0x80`), domain-separation bit (top bit
of x4 instead of the bottom bit) and IVs. Each difference is one `case "sp800-232"` branch in
`src/version-helpers.ts` or a field in `src/variants.ts`; `encrypt`, `decrypt` and the hash sponge
are shared by both versions. [`docs/version-differences.md`](docs/version-differences.md) explains
every difference, why it changes the KATs, and where it is handled.

### Usage (SP 800-232)

```ts
import { encrypt, decrypt, asconHash256, ASCON_AEAD128_SP800_232, bytesToHex, hexToBytes } from "./src/index.js";

const key = hexToBytes("000102030405060708090A0B0C0D0E0F");
const nonce = hexToBytes("101112131415161718191A1B1C1D1E1F");
const ad = new TextEncoder().encode("header v1");
const plaintext = new TextEncoder().encode("hello ascon");

const sealed = encrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, plaintext);
console.log(bytesToHex(sealed));
// FDD23EF0B8E8528CEA4B2F4FB56A4CABD8B71D9EF0E19E08A1FFEF

const opened = decrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, sealed);
console.log(opened === null ? "REJECTED" : new TextDecoder().decode(opened)); // hello ascon

sealed[0] ^= 1;
console.log(decrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, sealed)); // null

console.log(bytesToHex(asconHash256(new TextEncoder().encode("abc"))));
// 45AA03431C3C829B3B066F33E844B0CC4D20A45AF92D3DCFDF34F40FC20935CF
```

The two versions are **not interchangeable**: the same key, nonce, AD and plaintext give a
completely different ciphertext and tag, and a v1.2 ciphertext does not decrypt under
`ASCON_AEAD128_SP800_232` (or the reverse). `asconHash` (v1.2) and `asconHash256` give different
digests. Input validation accepts exactly three AEAD variants: `ASCON_128_V12`, `ASCON_128A_V12`
and `ASCON_AEAD128_SP800_232`.

### KAT results (all five sets)

| Variant | Specification | KAT source | Records | Passed | Failed |
| --- | --- | --- | --- | --- | --- |
| Ascon-128 | Ascon v1.2 | ascon-c tag `v1.2.8` | 1089 | 1089 | 0 |
| Ascon-128a | Ascon v1.2 | ascon-c tag `v1.2.8` | 1089 | 1089 | 0 |
| Ascon-Hash | Ascon v1.2 | ascon-c tag `v1.2.8` | 1025 | 1025 | 0 |
| Ascon-AEAD128 | NIST SP 800-232 | ascon-c commit `446347f2` | 1089 | 1089 | 0 |
| Ascon-Hash256 | NIST SP 800-232 | ascon-c commit `446347f2` | 1025 | 1025 | 0 |
| **Total** | | | **5317** | **5317** | **0** |

The SP 800-232 files are pinned to commit `446347f21b209f3921c65ece70027c366cbe1693`, because the
`v1.3.0` tag does not contain them (see `test/kat/sp800-232/SOURCE.md`). Full results, including
tamper / wrong-key / round-trip / boundary / permutation-call / cross-version tests, are in
`reports/milestone-3.md` (regenerate with `npm run report:m3`).

### Out of scope

These SP 800-232 features are **not implemented**:

- tag truncation
- nonce masking
- Ascon-XOF128
- Ascon-CXOF128

## Benchmarks (Milestones 4 and 4b)

Measurements are written to `bench/results/` and summarized in `reports/milestone-4.md`:

- **C baseline:** the designers' reference code (`ascon-c`, tag `v1.2.8`), `ref` and `opt64`
  implementations, measured with its own `getcycles` program (rdtsc cycles). It is cloned and built
  **outside this repository** under `~/ascon-bench` in WSL. No ascon-c code is copied into this repo.
  The C build must pass ascon-c's own KAT check before it is timed.
- **TypeScript:** the permutation in three tiers (naive BigInt, readable Uint32Array, tuned), and the
  full Ascon operations from `src/` with the readable AND the tuned permutation injected into the same
  mode code, plus the mode layer alone (no-op permutation). Run as compiled JavaScript under plain
  `node`, pinned to one logical CPU. Every function is checked against official KAT records before it
  is timed.
- **Node built-in crypto:** AES-128-GCM, ChaCha20-Poly1305 and SHA-256 (native OpenSSL) as baselines.

The **tuned permutation** (`src/permutation.tuned.ts`) is written from the same specification as the
readable one, keeps the state in local variables and allocates nothing per call. It is about 27x faster
than the readable version; `reports/perf-diagnosis.md` explains why the readable one is slow (frozen
rotation table, per-call constants array, not allocation) with CPU profiles and allocation counts.

```bash
npm run typecheck && npm test && npm run kat:verify   # correctness gate first
npm run bench:probe        # core-type probe (about 2 minutes); writes bench/config.json
npm run bench:final        # the clean final run (see below)
npm run perf:diagnose      # profiles + allocation counts -> reports/perf-diagnosis.md

# individual steps (add -- --quick for a smoke test; quick results go to bench/results-quick/)
npm run bench:ts           # TypeScript + Node crypto
npm run bench:c            # C baseline (WSL)
npm run report:m4          # reports/milestone-4.md (report:m4 -- --quick for the smoke-test data)
```

**`bench:final`** refuses to start if the working tree has uncommitted changes outside the generated
outputs (`bench/results/**`, `reports/**`, `dist-bench/`), then runs typecheck and tests, `bench:ts`,
`bench:c` and `report:m4`, and prints the dirty flag. The dirty check runs at the **start** of a
benchmark and ignores generated outputs, and the remaining changed paths are recorded in
`bench/results/ts/environment.json` as `dirtyPaths`. (The Milestone 4 check ran after the script had
already written its own result files, so it always reported `dirty: true`.)

**Core-type probe (`bench:probe`).** The Ryzen AI 9 HX 370 mixes fast Zen 5 and slower Zen 5c cores.
The probe times the tuned p^12 pinned to every logical CPU on Windows, and measures every logical CPU's
effective clock in WSL with a dependent `add` chain (`scripts/probe/freq.c`, checked with objdump). It
picks one CPU that is fast on both sides and writes it to `bench/config.json`, which `bench:ts` and
`bench:c` read (override with `ASCON_BENCH_CPU`, or `--cpu N`). Result on this machine: on Windows,
logical CPUs 0-7 form the fast group and 8-23 the slow group; in WSL every logical CPU runs at about
5 GHz, because WSL's CPUs are virtual processors that Hyper-V places on physical cores. So the same
index does not mean the same physical core on both sides (see the report).

**Pinning:** on Windows, `bench-ts` relaunches itself with `cmd.exe start "" /b /wait /affinity <mask>`
and reads its own `ProcessorAffinity` back through PowerShell to verify the pin; in WSL, `bench-c` uses
`taskset -c <cpu>`.

**Power settings used for the recorded runs:** plugged in, G-Helper **Turbo** profile, **iGPU only**,
Windows **Energy Saver off**, Windows power mode **Best performance**. (The first Milestone 4 run was
made with Energy Saver on and was about 2.5x slower; see the git history.)

**Requirements:** Windows with WSL2 and the `Ubuntu` distribution, with `build-essential`, `cmake`
and `git` installed (`sudo apt install build-essential cmake git`). `bench:c` and the WSL half of
`bench:probe` are called through `wsl -d Ubuntu`.

## Project layout

```
docs/
  version-differences.md v1.2 vs SP 800-232: every difference, why the KATs differ, where it is handled
src/
  index.ts               public API (encrypt, decrypt, asconHash, asconHash256, variants, hex helpers)
  aead.ts                shared AEAD mode: Ascon-128, Ascon-128a, Ascon-AEAD128
  hash.ts                shared hash sponge: Ascon-Hash, Ascon-Hash256
  variants.ts            parameter sets (rate, rounds, IV) for each variant + validation
  version-helpers.ts     byte order, padding, domain separation (one branch per spec version)
  constants.ts           round constants, rotation amounts, round-count helpers
  permutation.ts         main permutation (32-bit hi/lo halves), readable reference
  permutation.tuned.ts   tuned permutation: same interface and results, no allocations (Milestone 4b)
  permutation.bigint.ts  BigInt reference permutation (cross-checking only)
  hex.ts                 hex <-> words / bytes helpers
test/
  permutation.test.ts    Milestone 1: permutation tests
  kat.test.ts            Milestone 2: every official KAT record + KAT parser tests
  aead.test.ts           Milestone 2: tamper, wrong key, round-trip, boundary, call count, validation
  hash.test.ts           Milestone 2: hash initial state, call count, input handling
  sp800-232.test.ts      Milestone 3: SP 800-232 KATs, Hash256 self-test, properties, helpers, validation
  cross-version.test.ts  Milestone 3: v1.2 vs SP 800-232 differ; no cross-decryption; shared permutation
  stats.test.ts          Milestone 4: median / quartile helpers used by the benchmarks
  permutation.tuned.test.ts  Milestone 4b: tuned permutation vs paper, readable version, all 5 KAT sets, planted bug
  bench-lib.test.ts      Milestone 4b: dirty-flag path filtering, fast/slow core split
  helpers/               KAT parser, seeded RNG, byte comparison, counting permutation, AEAD property tests
  kat/v1.2/              official v1.2 KAT files + SOURCE.md (ascon-c tag v1.2.8)
  kat/sp800-232/         official SP 800-232 KAT files + SOURCE.md (ascon-c commit 446347f2)
scripts/
  selftest.ts            prints the paper self-test as a table
  verify-kats.ts         downloads (if missing) and verifies all KAT files
  report-m2.ts           runs the suite and writes reports/milestone-2.md
  report-m3.ts           runs the suite and writes reports/milestone-3.md
  bench-c.sh             C baseline: builds ascon-c in WSL (~/ascon-bench) and runs getcycles
  bench-ts.ts            TypeScript + Node crypto benchmarks (compiled to dist-bench/, run with node)
  report-m4.ts           reads bench/results/ and writes reports/milestone-4.md
  bench-final.ts         clean final run: refuses on a dirty tree, then gate + benchmarks + report
  core-probe.ts          core-type probe (Windows side) + chooses bench/config.json
  perf-diagnose.ts       profiles / allocations / mode-layer share -> reports/perf-diagnosis.md
  probe/freq.c           effective-GHz probe (dependent add chain), WSL side; probe/freq-probe.sh runs it
  lib/                   stats, affinity (pinning), git-status (dirty flag), bench-config, cluster
bench/config.json        benchmark CPU chosen by the core probe, with the reason
bench/results/           raw benchmark output (c/, ts/, probe/, perf/), committed
reports/                 generated reports
```

## Install and run

Requires Node.js 22.12+ (or 24+), which is what Vitest 5 needs.

```bash
npm install          # install dev dependencies (typescript, vitest, tsx, @types/node)
npm test             # run the whole test suite (including all KAT records)
npm run selftest     # print the paper self-test table
npm run kat:verify   # verify the KAT files (checksums, record counts, line endings)
npm run report:m2    # run the suite and write reports/milestone-2.md
npm run report:m3    # run the suite and write reports/milestone-3.md
npm run typecheck    # TypeScript strict-mode check, no output files
npm run build        # compile to dist/
```

### What the Milestone 1 tests check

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

This state is also the starting state of Ascon-Hash (checked in `test/hash.test.ts`).

## Roadmap

1. Ascon v1.2 permutation p^r ✅
2. Ascon-128 / Ascon-128a AEAD (v1.2) + official KATs ✅ (plus Ascon-Hash)
3. NIST SP 800-232 Ascon-AEAD128 mode + KATs ✅ (plus Ascon-Hash256)
4. Benchmarks vs the ascon-c C code and Node's AES-GCM / ChaCha20-Poly1305 ✅ (see `reports/milestone-4.md`)

## Environment

Fill in when recording results:

| Item | Value |
| --- | --- |
| CPU | _TBD_ |
| OS | _TBD_ |
| Node.js version | _TBD_ |
| Commit hash | _TBD_ |
