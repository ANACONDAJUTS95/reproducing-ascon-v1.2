# ascon-ts-reproduction

An independent TypeScript reproduction of **Ascon v1.2** (the permutation, the Ascon-128 and
Ascon-128a authenticated ciphers, and Ascon-Hash) as published in the Journal of Cryptology, extended
with the **NIST SP 800-232** standard versions (Ascon-AEAD128 and Ascon-Hash256). Written for a
CSC766M Track 3 reproduction study. All **5,317 official Known-Answer Tests pass**, and the paper's
performance ratios are compared with measurements of the designers' C code and of this implementation.

> **Research code. No security claims.** JavaScript cannot guarantee constant-time execution, and
> nothing here has been reviewed for side-channel resistance. Do not use it to protect real data.

## What is reproduced

[1] C. Dobraunig, M. Eichlseder, F. Mendel, and M. Schläffer, "Ascon v1.2: Lightweight
authenticated encryption and hashing," *Journal of Cryptology*, vol. 34, no. 3, Art. no. 33,
2021, doi: [10.1007/s00145-021-09398-9](https://doi.org/10.1007/s00145-021-09398-9).

- **Correctness:** the permutation, Ascon-128, Ascon-128a and Ascon-Hash (v1.2), checked against
  the paper's permutation test vector and every official KAT record.
- **Performance claims:** the shape of the paper's Table 19 (cycles per byte by message length),
  as ratios that do not depend on clock speed.
- **Extension:** NIST SP 800-232 Ascon-AEAD128 and Ascon-Hash256 in the same codebase, with every
  difference from v1.2 explained in [`docs/version-differences.md`](docs/version-differences.md).

## Independence

The implementation was **written from the specification** (the paper, and NIST SP 800-232 for the
extension). No code was copied or ported from ascon-c, pyascon or any npm Ascon package. The
designers' C code, [ascon-c](https://github.com/ascon/ascon-c), is used only in two ways:

1. as the **source of the official KAT files** (`test/kat/`, see [KAT provenance](#kat-provenance)), and
2. as an **external benchmark baseline**, cloned and built outside this repository (under
   `~/ascon-bench` in WSL) by `scripts/bench-c.sh`. Only its benchmark output is stored here.

## Results summary

Every number below is copied from the report named in the last column.

| Result | Value | Source |
|---|---|---|
| Official KAT records passing (5 sets, v1.2 + SP 800-232) | **5317 / 5317**, 0 failed | `reports/milestone-3.md` (KAT table, Total) |
| Paper vs C opt64: Ascon-128 long / Ascon-128a long | paper **1.46**, measured **1.50** | `reports/milestone-4.md` section 4 |
| Paper vs C opt64: Ascon-Hash long / Ascon-128 long | paper **~2** (approx.), measured **1.93** | `reports/milestone-4.md` section 4 |
| Paper vs C opt64: Ascon-128 1 B cost / long cost | paper **32.2**, measured **32.6** | `reports/milestone-4.md` section 4 |
| C opt64, Ascon-128, long messages | **3.0** TSC cycles/byte, **7.52** estimated core cycles/byte (paper, i5-6300U: 11.4) | `reports/milestone-4.md` sections 2 and 5h |
| TypeScript p^12: BigInt / readable / tuned | **12,455** / **3,243** / **124.0** ns per call | `reports/milestone-4.md` section 5a |
| Tuned p^12 speedup | **26.1x** vs readable, **100x** vs BigInt | `reports/milestone-4.md` section 5a |
| TypeScript (tuned) vs C opt64, Ascon-128a encrypt, long messages | **8.10x** slower | `reports/milestone-4.md` section 5f |
| Why the readable permutation is slow | linear layer **76.9 %** of its time; per-call constants array **11.4 %**; GC only **5.6 %** | `reports/perf-diagnosis.md` |
| Mode layer share of Ascon-128a encrypt (tuned) | **71.9 %** at 0 B, **37.2 %** at 16384 B | `reports/milestone-4.md` section 5g |
| Ascon-AEAD128 (tuned) vs Node AES-128-GCM, 16384 B | **20.9x** slower (native OpenSSL with AES-NI) | `reports/milestone-4.md` section 5d |

In short: the C reference code reproduces the paper's ratios closely, and this TypeScript
implementation is correct on every official test vector but slower than C per byte (exact factors
per function and length in `reports/milestone-4.md` section 5f).

## Quick start

Requires Node.js 22.12+ (or 24+).

```bash
npm ci                 # install the exact dependency versions from package-lock.json
npm run typecheck      # TypeScript strict-mode check
npm test               # all tests, including every official KAT record
npm run kat:verify     # check the KAT files: SHA-256, record counts, first records, LF line endings
npm run selftest       # print the paper's permutation test vector
```

Usage (`src/index.ts`):

```ts
import { encrypt, decrypt, asconHash, asconHash256, ASCON_128_V12, ASCON_AEAD128_SP800_232, hexToBytes } from "./src/index.js";

const key = hexToBytes("000102030405060708090A0B0C0D0E0F");
const nonce = hexToBytes("101112131415161718191A1B1C1D1E1F"); // never reuse with the same key
const ad = new TextEncoder().encode("header");
const msg = new TextEncoder().encode("hello ascon");

const sealed = encrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, msg); // ciphertext || 16-byte tag
const opened = decrypt(ASCON_AEAD128_SP800_232, key, nonce, ad, sealed); // plaintext, or null if modified
const digest = asconHash256(msg); // 32 bytes (v1.2 Ascon-Hash: asconHash)
```

Variants: `ASCON_128_V12`, `ASCON_128A_V12` (Ascon v1.2) and `ASCON_AEAD128_SP800_232`. The two
versions are not interchangeable: the same inputs give different outputs (see `docs/version-differences.md`).

## Benchmarks

**Requirements:** Windows with WSL2 and the `Ubuntu` distribution with `build-essential`, `cmake` and
`git` (`sudo apt install build-essential cmake git`). The C baseline and the WSL half of the core probe
run through `wsl -d Ubuntu`.

**Power settings used for the recorded runs:** plugged in, G-Helper Turbo profile, iGPU only,
Windows Energy Saver off, Windows power mode Best performance.

```bash
npm run bench:probe    # core-type probe (about 2 minutes); writes bench/config.json (benchmark CPU)
npm run bench:final    # refuses on a dirty tree; typecheck + tests, bench:ts, bench:c, report:m4
npm run perf:diagnose  # CPU profiles and allocation counts -> reports/perf-diagnosis.md
npm run figures        # paper figures and tables from the committed results (no benchmark is run)

# individual steps (add -- --quick for a smoke test; quick results go to bench/results-quick/)
npm run bench:ts       # TypeScript + Node built-in crypto
npm run bench:c        # ascon-c v1.2.8 baseline (getcycles), in WSL
npm run report:m4      # reports/milestone-4.md from the result files
```

What is measured: the C baseline (ascon-c `ref` and `opt64`, built with its own Release flags,
gated by its own KAT check), the permutation in three TypeScript tiers (naive BigInt, readable
Uint32Array, tuned), full operations with the readable and the tuned permutation, the mode layer
alone, and Node's AES-128-GCM, ChaCha20-Poly1305 and SHA-256. Every TypeScript function is checked
against official KAT records before it is timed. Both sides run pinned to the CPU chosen by the core
probe. Details and all numbers: `reports/milestone-4.md`.

## Paper figures and tables

`npm run figures` writes, from the committed results only:

- `paper/figures/`: five figures as SVG and 600 dpi PNG (3.5 in wide, grayscale-safe, no titles),
  with suggested captions in `paper/figures/README.md`;
- `paper/tables/`: T1 KAT results, T2 Table 19 comparison, T2b getcycles rounding, T3 ratios,
  T4 TypeScript summary, T5 environment, each as Markdown and as a plain LaTeX `tabular`.

`test/figures-data.test.ts` recomputes every number in T2-T4 from the result files.

## Presentation

`presentation/` holds an interactive slide deck for a 10-minute talk on this study: a static
Next.js site with its own `package.json`. It runs the code in `src/` in the browser (permutation
stepper, a KAT subset, an AEAD demo) and reads every number from the committed result files at
build time. See [`presentation/README.md`](presentation/README.md) for how to run it, the presenter
keys and deployment.

## Repository layout

```
src/                  implementation (index.ts is the public API)
  permutation.ts        readable permutation (reference)     permutation.tuned.ts  tuned, same results
  permutation.bigint.ts BigInt permutation (cross-check)     constants.ts          round constants, rotations
  aead.ts / hash.ts     shared AEAD mode and hash sponge (v1.2 and SP 800-232)
  variants.ts           parameter sets and IVs               version-helpers.ts    byte order, padding, domain separation
test/                 Vitest tests (KATs, properties, cross-version, tuned permutation, benchmark helpers, tables)
  kat/v1.2/, kat/sp800-232/   official KAT files + SOURCE.md
scripts/              KAT verification, reports, benchmarks, core probe, diagnosis, figures
bench/                config.json (benchmark CPU) and results/ (raw C and TypeScript results, probe, diagnosis)
reports/              milestone reports, KAT verification, performance diagnosis
paper/                generated figures and tables
docs/                 version-differences.md (v1.2 vs SP 800-232)
presentation/         slide site for the talk (separate package, see presentation/README.md)
```

## KAT provenance

From [ascon-c](https://github.com/ascon/ascon-c) (license CC0 1.0, see `THIRD_PARTY.md`), stored
byte-for-byte with LF line endings (`.gitattributes`: `test/kat/** -text`). `npm run kat:verify` checks
them.

| File | Source ref | Records | SHA-256 |
|---|---|---|---|
| `test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt` | tag `v1.2.8` | 1089 | `6d616b2ab817f391030ab3ba15dff37fad20433f7a7ac925aadcba550b12e3b0` |
| `test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt` | tag `v1.2.8` | 1089 | `d453a54fd663316a6223734013dcd2d732e2b1dee0c85391cf6f818000322fd9` |
| `test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt` | tag `v1.2.8` | 1025 | `d2bcd84caf152a643eb6e7615bd39b7f18a3d2465d5936d1b76aef7a173975ca` |
| `test/kat/sp800-232/asconaead128/LWC_AEAD_KAT_128_128.txt` | commit `446347f21b209f3921c65ece70027c366cbe1693` | 1089 | `bbbc34692fe05e5fda0a3b025585622ab3e3747495e5e3655b29aae8c2a4bd33` |
| `test/kat/sp800-232/asconhash256/LWC_HASH_KAT_128_256.txt` | commit `446347f21b209f3921c65ece70027c366cbe1693` | 1025 | `b7d6fbc51362f0d62bc7e57b21f3e83242983434a7c92320a4956d915749df17` |

The SP 800-232 files are pinned to a commit because the `v1.3.0` tag does not contain them. Values
from `test/kat/v1.2/SOURCE.md` and `test/kat/sp800-232/SOURCE.md`.

## Limitations

- **Paper values** for Table 19 were typed in by hand and still need to be checked against the
  J. Cryptology PDF; the paper's Ascon-Hash ratio (~2) is approximate.
- **Cycles:** ascon-c's `getcycles` counts rdtsc reference cycles (1996 MHz TSC here), not core
  cycles; "estimated core cycles" use one measured core frequency (5.002 GHz) and are estimates.
  `getcycles` prints cycles/byte with one decimal, which rounds the small long-message values
  (see `paper/tables/t2b-c-precision.md`).
- **Machine:** one laptop (AMD Ryzen AI 9 HX 370, hybrid Zen 5 / Zen 5c), turbo not disabled, the C
  side inside WSL2 (Hyper-V virtual CPUs). The paper used an Intel i5-6300U, so absolute cycle
  counts are not directly comparable; ratios are.
- **TypeScript:** JIT-compiled; results are for warmed-up code. The mode layer (`src/aead.ts`,
  `src/hash.ts`) is not tuned and dominates short messages (`reports/perf-diagnosis.md`).
- **Node baselines** are native OpenSSL (AES-NI) and include per-call cipher setup.
- **Not implemented** (SP 800-232): tag truncation, nonce masking, Ascon-XOF128, Ascon-CXOF128.

## No security claims

This is research code for a reproduction study. It is **not constant-time** (JavaScript cannot
guarantee it), has not been audited, and makes no claim of resistance to timing, power or other
side-channel attacks. Do not use it in production or to protect real secrets.

## Authors

- Anthon Chris Ellys S. Sepacio
- Feranz C. Salonga

De La Salle University, Manila, Philippines.

## License and citation

MIT, see [`LICENSE`](LICENSE). Third-party material (the KAT files): [`THIRD_PARTY.md`](THIRD_PARTY.md).
To cite this repository, see [`CITATION.cff`](CITATION.cff); please also cite the original paper [1].
