# Milestone 4 report: performance benchmarks

Generated: 2026-11-24T04:53:35.110Z (from the result files in `bench/results/`)

All measured numbers below are read from `bench/results/c/*` (ascon-c `getcycles`), `bench/results/ts/*` (TypeScript and Node built-in crypto), `bench/results/probe/*` and `bench/config.json` (core probe). The only hand-typed numbers are the paper's Table 19 values, labelled as such.

## 1. Environment

### C baseline (WSL2)

| Item | Value |
|---|---|
| Timestamp | 2026-11-24 12:53:32 PST (UTC+08:00) |
| Kernel | `Linux PRIME 6.6.87.2-microsoft-standard-WSL2 #1 SMP PREEMPT_DYNAMIC Thu Jun  5 18:30:46 UTC 2025 x86_64 x86_64 x86_64 GNU/Linux` |
| CPU (lscpu) | AMD Ryzen AI 9 HX 370 w/ Radeon 890M |
| Compiler | gcc (Ubuntu 13.3.0-6ubuntu2~24.04.1) 13.3.0 |
| CMake | cmake version 3.28.3 |
| ascon-c | https://github.com/ascon/ascon-c, tag `v1.2.8`, commit `b359dc54e323608008d859d54158570437a40425` |
| CMake options | `-DCMAKE_BUILD_TYPE=Release -DVERSION_LIST=v12 -DALG_LIST=ascon128;ascon128a;asconhash -DIMPL_LIST=ref;opt64 -DTEST_LIST=genkat;getcycles` |
| Compiler flags (opt64 aead.c) | `-O3 -DNDEBUG -std=c99 -O2 -fomit-frame-pointer -march=native -mtune=native` |
| C correctness gate | ascon-c genkat ctest (compares with the official KATs): 100% tests passed, 0 tests failed out of 6 |
| Pinning | taskset -c 2 (logical CPU 2; chosen by: bench/config.json) |
| Runs per binary | 5 |
| Timer | rdtsc (tests/cpucycles.h: __rdtsc), i.e. reference TSC cycles at a constant frequency, not core clock cycles |
| TSC frequency | 1996.205 MHz (source: dmesg: tsc: Detected 1996.205 MHz processor) |

Note on flags: CMake's Release defaults (`-O3 -DNDEBUG`) come first and ascon-c's own `REL_FLAGS` (`-std=c99 -O2 -fomit-frame-pointer -march=native -mtune=native`) come after them. GCC uses the last `-O` option, so the effective optimization level is `-O2`, as ascon-c intends.

### TypeScript and Node built-in crypto (Windows)

| Item | Value |
|---|---|
| Timestamp | 2026-11-24T04:41:25.685Z (local time zone Asia/Manila, UTC+8) |
| OS | Windows 11 Home 10.0.26300 (win32 x64) |
| CPU | AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 logical CPUs) |
| Node.js / V8 / OpenSSL | v24.16.0 / 13.6.233.17-node.49 / 3.5.6 |
| Run under | plain `node` on compiled JavaScript (`dist-bench/`, built by `tsc -p tsconfig.bench.json`), no TypeScript loader |
| Pinning | cmd.exe start /affinity 4; requested CPU 2 (mask 0x4); verified mask 0x4 (read back via PowerShell ProcessorAffinity): pinned as requested |
| Git commit | `5f0402bab119b253b27a5b5a9ce0357a3971a636`, dirty = false (checked at the start of the run, generated outputs ignored) |
| Power settings | plugged in; G-Helper Turbo; iGPU only; Windows Energy Saver off; Windows power mode Best performance (as stated by the operator, not measured) |
| Samples | 30 per case, each at least 50 ms (batch size calibrated) |
| Warm-up | at least 10000 calls and at least 1000 ms per case (capped at 10000 ms) |
| Timer | process.hrtime.bigint() |
| Statistics | median and quartiles (linear interpolation (type 7)) |
| TSC GHz used for cycles/byte | 1.996197 (from bench/results/c/environment.txt (dmesg: tsc: Detected 1996.197 MHz processor)) |
| Correctness checks before timing | p^12 (BigInt, Uint32 readable, tuned): Milestone 1 self-test; Ascon-128 encrypt + decrypt, readable and tuned: KAT Count = 1057; Ascon-128 encrypt + decrypt, readable and tuned: KAT Count = 1089; Ascon-128a encrypt + decrypt, readable and tuned: KAT Count = 1057; Ascon-128a encrypt + decrypt, readable and tuned: KAT Count = 1089; Ascon-AEAD128 encrypt + decrypt, readable and tuned: KAT Count = 1057; Ascon-AEAD128 encrypt + decrypt, readable and tuned: KAT Count = 1089; Ascon-Hash, readable and tuned: KAT Count = 1; Ascon-Hash, readable and tuned: KAT Count = 1025; Ascon-Hash256, readable and tuned: KAT Count = 1; Ascon-Hash256, readable and tuned: KAT Count = 1025; Ascon AEAD round trips on the benchmark inputs (10 sizes, 3 variants, readable and tuned); aes-128-gcm and chacha20-poly1305 round trips (10 sizes); sha256('abc') known answer |
| Sink (proves results were consumed) | 127 |

### Commands to reproduce

```bash
npm install
npm run typecheck && npm test && npm run kat:verify   # correctness gate
npm run bench:probe        # core-type probe; writes bench/config.json (chosen CPU)
npm run bench:final        # refuses on a dirty tree; typecheck + tests, bench:ts, bench:c, report:m4
# or step by step:
npm run bench:ts           # TypeScript + Node crypto, pinned to the CPU in bench/config.json
npm run bench:c            # C baseline in WSL Ubuntu (clones/builds ascon-c under ~/ascon-bench)
npm run report:m4          # this report
npm run perf:diagnose      # reports/perf-diagnosis.md (profiles, allocations, mode-layer share)
```

### Core-type probe (which logical CPU is a fast core?)

The Ryzen AI 9 HX 370 mixes Zen 5 and Zen 5c cores. `npm run bench:probe` measured every logical CPU on both sides: on Windows, the tuned p^12 pinned to each CPU (same `start /affinity` method as bench-ts, mask verified); in WSL, the effective core frequency from a dependent chain of 1-cycle `add` instructions (`scripts/probe/freq.c`, chain verified with objdump: 64 dependent 'add $0x1' on %rax (the chain); other registers at most 1 add (loop counter); no SIMD). Groups are split at the largest relative gap; a split counts as clear at a gap of x1.10 or more.

| Logical CPU | Windows: tuned p^12 median ns | Windows group | WSL: effective GHz (median) | WSL: sched_getcpu |
|---|---|---|---|---|
| 0 | 124 | fast | 5.09 | 0 |
| 1 | 123 | fast | 5.09 | 1 |
| 2 **(chosen)** | 122 | fast | 5.00 | 2 |
| 3 | 123 | fast | 5.09 | 3 |
| 4 | 123 | fast | 5.00 | 4 |
| 5 | 123 | fast | 5.09 | 5 |
| 6 | 122 | fast | 5.09 | 6 |
| 7 | 123 | fast | 5.08 | 7 |
| 8 | 190 | slow | 5.01 | 8 |
| 9 | 187 | slow | 5.09 | 9 |
| 10 | 183 | slow | 5.09 | 10 |
| 11 | 183 | slow | 5.09 | 11 |
| 12 | 183 | slow | 5.09 | 12 |
| 13 | 183 | slow | 5.09 | 13 |
| 14 | 183 | slow | 5.02 | 14 |
| 15 | 183 | slow | 5.09 | 15 |
| 16 | 183 | slow | 5.01 | 16 |
| 17 | 183 | slow | 5.09 | 17 |
| 18 | 183 | slow | 5.01 | 18 |
| 19 | 183 | slow | 5.09 | 19 |
| 20 | 183 | slow | 5.01 | 20 |
| 21 | 183 | slow | 5.09 | 21 |
| 22 | 183 | slow | 5.09 | 22 |
| 23 | 183 | slow | 5.08 | 23 |

- **Windows:** two clear clusters (gap x1.48): fast CPUs 0, 1, 2, 3, 4, 5, 6, 7; slow CPUs 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23. The fast/slow ratio is consistent with Zen 5 vs Zen 5c cores; the core type itself is inferred from speed, not read from a hardware register.
- **WSL:** no clear clusters (gap x1.012): all 24 logical CPUs ran at 5.00-5.09 GHz, i.e. every WSL CPU behaved like a fast core. WSL's logical CPUs are virtual processors that the Hyper-V scheduler places on physical cores; the data shows a busy one is given a fast core, so `taskset -c N` in WSL does not select a physical core.
- **Chosen:** logical CPU **2**. Logical CPU 2: on Windows it is in the fast group (tuned p^12 median 121.9 ns; fast group 121.9-123.9 ns on CPUs 0, 1, 2, 3, 4, 5, 6, 7, slow group 182.9-190.0 ns on CPUs 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, gap x1.48). In WSL all 24 logical CPUs run at 5.00-5.09 GHz with no clear split (gap x1.012), i.e. every WSL CPU behaved like a fast core; CPU 2 measured 5.00 GHz. CPU 2 kept for comparability with the Milestone 4 runs.
- **Core frequency for estimates:** 5.002 GHz (bench/results/probe/wsl.csv (median effective GHz of logical CPU 2 in WSL)), vs TSC 2.00 GHz.

## 2. C baseline (ascon-c v1.2.8), cycles/byte, Table 19 layout

Each cell is the **median over the 5 runs** of getcycles' own per-run median (getcycles times 16 repetitions per length). Cycles are **rdtsc reference cycles** at the TSC frequency above, not core clock cycles. "long" is getcycles' largest length, 2048 bytes. AEAD = encryption only, empty associated data.

| Algorithm | Impl | 1 | 8 | 16 | 32 | 64 | 1536 | long (2048) |
|---|---|---|---|---|---|---|---|---|
| Ascon-128 | ref | 132 | 20.1 | 12.0 | 7.9 | 5.9 | 4.0 | 3.9 |
| Ascon-128 | opt64 | 97.7 | 14.3 | 8.6 | 5.8 | 4.4 | 3.0 | 3.0 |
| Ascon-128a | ref | 132 | 16.6 | 10.7 | 6.8 | 4.9 | 3.0 | 3.0 |
| Ascon-128a | opt64 | 98.4 | 14.9 | 7.9 | 4.9 | 3.4 | 2.1 | 2.0 |
| Ascon-Hash | ref | 254 | 38.3 | 22.5 | 14.5 | 10.5 | 6.7 | 6.6 |
| Ascon-Hash | opt64 | 193 | 28.6 | 17.2 | 11.5 | 8.6 | 5.9 | 5.8 |

Run-to-run spread (smallest - largest per-run median across the 5 runs):

| Algorithm | Impl | 1 | 8 | 16 | 32 | 64 | 1536 | long (2048) |
|---|---|---|---|---|---|---|---|---|
| Ascon-128 | ref | 125-133 | 19.3-20.5 | 11.6-12.2 | 7.7-8.1 | 5.8-6.1 | 3.9-4.1 | 3.9-4.1 |
| Ascon-128 | opt64 | 97.2-97.8 | 14.2-14.3 | 8.6-8.6 | 5.7-5.8 | 4.3-4.4 | 3.0-3.0 | 3.0-3.0 |
| Ascon-128a | ref | 131-133 | 16.5-16.6 | 10.6-10.7 | 6.8-6.9 | 4.8-4.9 | 3.0-3.0 | 3.0-3.0 |
| Ascon-128a | opt64 | 98.0-101 | 14.8-15.3 | 7.9-8.0 | 4.9-5.0 | 3.4-3.5 | 2.0-2.1 | 2.0-2.0 |
| Ascon-Hash | ref | 254-254 | 38.1-38.4 | 22.4-22.6 | 14.4-14.6 | 10.5-10.6 | 6.6-6.7 | 6.5-6.6 |
| Ascon-Hash | opt64 | 193-194 | 28.6-28.6 | 17.1-17.2 | 11.4-11.5 | 8.6-8.6 | 5.8-5.9 | 5.8-5.8 |

For comparison, the same table using getcycles' per-run **minimum** (median over the 5 runs); ascon-c's own summary row uses the minimum:

| Algorithm | Impl | 1 | 8 | 16 | 32 | 64 | 1536 | long (2048) |
|---|---|---|---|---|---|---|---|---|
| Ascon-128 | ref | 130 | 20.1 | 11.9 | 7.9 | 5.9 | 4.0 | 3.9 |
| Ascon-128 | opt64 | 97.5 | 14.3 | 8.6 | 5.8 | 4.3 | 3.0 | 3.0 |
| Ascon-128a | ref | 132 | 16.5 | 10.7 | 6.8 | 4.9 | 3.0 | 3.0 |
| Ascon-128a | opt64 | 98.1 | 11.6 | 7.9 | 4.9 | 3.4 | 2.0 | 2.0 |
| Ascon-Hash | ref | 253 | 38.2 | 22.5 | 14.5 | 10.5 | 6.6 | 6.6 |
| Ascon-Hash | opt64 | 193 | 28.6 | 17.1 | 11.4 | 8.6 | 5.8 | 5.8 |

## 3. Paper Table 19 (Intel i5-6300U)

> **From the paper, to be verified against the J. Cryptology PDF.** These values were typed in, not measured here.

| Algorithm | 1 | 8 | 16 | 32 | 64 | 1536 | long |
|---|---|---|---|---|---|---|---|
| Ascon-128 | 367 | 58.0 | 35.0 | 23.0 | 17.6 | 11.9 | 11.4 |
| Ascon-128a | 365 | 47.0 | 31.0 | 19.0 | 13.5 | 8.0 | 7.8 |

Absolute cycle counts are not directly comparable: the paper used a different CPU (Skylake, 2015), and our cycles are TSC reference cycles on a virtualized Zen 5 system where the cores run above the TSC frequency. Ratios (next section) cancel most of this.

## 4. Paper vs measured: ratios (key table)

Ratios of cycles/byte. "long" = paper's long messages; C: 2048 B; TypeScript: 16384 B. Ratios do not depend on the TSC frequency, so they are the fairest paper-vs-measured comparison.

| Ratio | Paper (Table 19) | C opt64 | C ref | TypeScript (readable) | TypeScript (tuned) |
|---|---|---|---|---|---|
| (i) Ascon-128: 1 B cost / long cost | 32.2 | 32.6 | 33.8 | 23.5 | 96.2 |
| (i) Ascon-128a: 1 B cost / long cost | 46.8 | 49.2 | 43.9 | 36.3 | 135 |
| (ii) Ascon-128 long / Ascon-128a long | 1.46 | 1.50 | 1.30 | 1.51 | 1.36 |
| (iii) Ascon-Hash long / Ascon-128 long | ~2 (approx., verify) | 1.93 | 1.69 | 1.89 | 1.60 |

## 5. TypeScript and Node built-in crypto

ns/call = median over the samples, IQR = [Q1, Q3]. cycles/byte = ns/byte x TSC GHz (1.996197 GHz), i.e. **TSC-equivalent** cycles, the same unit as the C table.

### 5a. Permutation p^12 only: three tiers

| Implementation | median ns/call | IQR ns [Q1, Q3] | TSC cycles/call | est. core cycles/call |
|---|---|---|---|---|
| p^12 permutation, BigInt (naive reference) | 12,455 | [12,422, 12,475] | 24862 | 62298 |
| p^12 permutation, Uint32Array (readable) | 3,243 | [3,233, 3,247] | 6475 | 16224 |
| p^12 permutation, tuned | 124.0 | [124.0, 124.1] | 248 | 620 |

- **Readable Uint32Array vs BigInt: 3.84x** faster (ratio of medians).
- **Tuned vs readable Uint32Array: 26.1x** faster.
- **Tuned vs BigInt: 100x** faster.
- Why the readable version is slow, with profiles and allocation counts: `reports/perf-diagnosis.md`.

### 5b. Full operations, every function and size

#### Ascon-128 (v1.2) encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 5,082 | [5,075, 5,099] | n/a | n/a | n/a |
| 1 | 5,107 | [5,100, 5,121] | 5107 | 10194 | [10180, 10224] |
| 8 | 6,236 | [6,217, 6,245] | 779 | 1556 | [1551, 1558] |
| 16 | 7,319 | [7,301, 7,334] | 457 | 913 | [911, 915] |
| 32 | 9,623 | [9,612, 9,650] | 301 | 600 | [600, 602] |
| 64 | 14,864 | [14,837, 14,903] | 232 | 464 | [463, 465] |
| 256 | 45,632 | [45,506, 45,720] | 178 | 356 | [355, 357] |
| 1024 | 202,686 | [202,188, 203,044] | 198 | 395 | [394, 396] |
| 1536 | 318,208 | [317,320, 318,903] | 207 | 414 | [412, 414] |
| 16384 | 3,559,775 | [3,553,764, 3,566,645] | 217 | 434 | [433, 435] |

#### Ascon-128 (v1.2) decrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 4,761 | [4,756, 4,769] | n/a | n/a | n/a |
| 1 | 4,758 | [4,753, 4,765] | 4758 | 9498 | [9487, 9511] |
| 8 | 5,856 | [5,851, 5,860] | 732 | 1461 | [1460, 1462] |
| 16 | 6,902 | [6,896, 6,908] | 431 | 861 | [860, 862] |
| 32 | 9,104 | [9,095, 9,120] | 285 | 568 | [567, 569] |
| 64 | 13,796 | [13,773, 13,840] | 216 | 430 | [430, 432] |
| 256 | 44,655 | [44,584, 44,746] | 174 | 348 | [348, 349] |
| 1024 | 201,371 | [201,084, 201,984] | 197 | 393 | [392, 394] |
| 1536 | 315,997 | [315,546, 317,264] | 206 | 411 | [410, 412] |
| 16384 | 3,560,544 | [3,556,050, 3,565,744] | 217 | 434 | [433, 434] |

#### Ascon-128a (v1.2) encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 5,238 | [5,211, 5,322] | n/a | n/a | n/a |
| 1 | 5,219 | [5,201, 5,273] | 5219 | 10417 | [10382, 10526] |
| 8 | 5,190 | [5,171, 5,203] | 649 | 1295 | [1290, 1298] |
| 16 | 6,620 | [6,612, 6,637] | 414 | 826 | [825, 828] |
| 32 | 8,140 | [8,122, 8,160] | 254 | 508 | [507, 509] |
| 64 | 11,605 | [11,591, 11,626] | 181 | 362 | [362, 363] |
| 256 | 30,809 | [30,701, 30,869] | 120 | 240 | [239, 241] |
| 1024 | 125,504 | [125,187, 125,902] | 123 | 245 | [244, 245] |
| 1536 | 200,311 | [199,476, 200,694] | 130 | 260 | [259, 261] |
| 16384 | 2,356,702 | [2,349,816, 2,360,288] | 144 | 287 | [286, 288] |

#### Ascon-128a (v1.2) decrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 4,849 | [4,844, 4,854] | n/a | n/a | n/a |
| 1 | 4,879 | [4,866, 4,884] | 4879 | 9739 | [9714, 9749] |
| 8 | 4,861 | [4,853, 4,875] | 608 | 1213 | [1211, 1217] |
| 16 | 6,228 | [6,225, 6,241] | 389 | 777 | [777, 779] |
| 32 | 7,633 | [7,623, 7,647] | 239 | 476 | [476, 477] |
| 64 | 10,576 | [10,558, 10,597] | 165 | 330 | [329, 331] |
| 256 | 29,910 | [29,811, 29,962] | 117 | 233 | [232, 234] |
| 1024 | 124,488 | [124,099, 124,732] | 122 | 243 | [242, 243] |
| 1536 | 198,179 | [197,603, 198,789] | 129 | 258 | [257, 258] |
| 16384 | 2,344,269 | [2,342,641, 2,347,505] | 143 | 286 | [285, 286] |

#### Ascon-AEAD128 (SP 800-232) encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 5,176 | [5,169, 5,183] | n/a | n/a | n/a |
| 1 | 5,211 | [5,202, 5,223] | 5211 | 10403 | [10385, 10426] |
| 8 | 5,196 | [5,191, 5,203] | 649 | 1296 | [1295, 1298] |
| 16 | 6,665 | [6,650, 6,679] | 417 | 832 | [830, 833] |
| 32 | 8,206 | [8,183, 8,261] | 256 | 512 | [510, 515] |
| 64 | 11,660 | [11,635, 11,688] | 182 | 364 | [363, 365] |
| 256 | 31,049 | [30,998, 31,208] | 121 | 242 | [242, 243] |
| 1024 | 126,637 | [126,318, 126,917] | 124 | 247 | [246, 247] |
| 1536 | 199,832 | [199,399, 200,254] | 130 | 260 | [259, 260] |
| 16384 | 2,345,889 | [2,340,307, 2,348,290] | 143 | 286 | [285, 286] |

#### Ascon-Hash (v1.2)

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 10,251 | [10,207, 10,336] | n/a | n/a | n/a |
| 1 | 10,422 | [10,408, 10,438] | 10422 | 20805 | [20777, 20836] |
| 8 | 12,617 | [12,595, 12,639] | 1577 | 3148 | [3143, 3154] |
| 16 | 14,519 | [14,487, 14,560] | 907 | 1811 | [1807, 1817] |
| 32 | 19,007 | [18,983, 19,025] | 594 | 1186 | [1184, 1187] |
| 64 | 29,011 | [28,915, 29,080] | 453 | 905 | [902, 907] |
| 256 | 95,473 | [95,291, 95,850] | 373 | 744 | [743, 747] |
| 1024 | 416,831 | [415,785, 419,184] | 407 | 813 | [811, 817] |
| 1536 | 633,795 | [632,308, 635,920] | 413 | 824 | [822, 826] |
| 16384 | 6,719,894 | [6,704,931, 6,746,663] | 410 | 819 | [817, 822] |

#### Ascon-Hash256 (SP 800-232)

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 10,371 | [10,339, 10,401] | n/a | n/a | n/a |
| 1 | 10,343 | [10,329, 10,368] | 10343 | 20646 | [20618, 20696] |
| 8 | 12,512 | [12,506, 12,540] | 1564 | 3122 | [3121, 3129] |
| 16 | 14,661 | [14,639, 14,693] | 916 | 1829 | [1826, 1833] |
| 32 | 18,930 | [18,900, 18,990] | 592 | 1181 | [1179, 1185] |
| 64 | 29,040 | [28,972, 29,143] | 454 | 906 | [904, 909] |
| 256 | 94,464 | [94,262, 94,756] | 369 | 737 | [735, 739] |
| 1024 | 416,348 | [415,629, 416,761] | 407 | 812 | [810, 812] |
| 1536 | 632,677 | [630,575, 633,992] | 412 | 822 | [819, 824] |
| 16384 | 6,718,450 | [6,704,288, 6,731,953] | 410 | 819 | [817, 820] |

#### Ascon-128 (v1.2) encrypt [tuned]

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 1,080 | [1,076, 1,084] | n/a | n/a | n/a |
| 1 | 1,062 | [1,050, 1,066] | 1062 | 2119 | [2097, 2128] |
| 8 | 1,124 | [1,118, 1,129] | 141 | 280 | [279, 282] |
| 16 | 1,223 | [1,206, 1,231] | 76.5 | 153 | [150, 154] |
| 32 | 1,401 | [1,394, 1,416] | 43.8 | 87.4 | [86.9, 88.3] |
| 64 | 2,231 | [2,214, 2,273] | 34.9 | 69.6 | [69.0, 70.9] |
| 256 | 4,329 | [4,310, 4,390] | 16.9 | 33.8 | [33.6, 34.2] |
| 1024 | 12,832 | [12,812, 12,919] | 12.5 | 25.0 | [25.0, 25.2] |
| 1536 | 18,528 | [18,470, 18,598] | 12.1 | 24.1 | [24.0, 24.2] |
| 16384 | 180,798 | [180,547, 181,176] | 11.0 | 22.0 | [22.0, 22.1] |

#### Ascon-128 (v1.2) decrypt [tuned]

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 882.8 | [881.5, 883.4] | n/a | n/a | n/a |
| 1 | 914.3 | [912.2, 924.3] | 914 | 1825 | [1821, 1845] |
| 8 | 988.6 | [987.5, 990.0] | 124 | 247 | [246, 247] |
| 16 | 1,084 | [1,083, 1,084] | 67.7 | 135 | [135, 135] |
| 32 | 1,251 | [1,248, 1,260] | 39.1 | 78.1 | [77.9, 78.6] |
| 64 | 1,594 | [1,591, 1,602] | 24.9 | 49.7 | [49.6, 50.0] |
| 256 | 3,953 | [3,935, 3,976] | 15.4 | 30.8 | [30.7, 31.0] |
| 1024 | 12,306 | [12,274, 12,336] | 12.0 | 24.0 | [23.9, 24.0] |
| 1536 | 17,871 | [17,831, 17,927] | 11.6 | 23.2 | [23.2, 23.3] |
| 16384 | 188,785 | [188,551, 189,020] | 11.5 | 23.0 | [23.0, 23.0] |

#### Ascon-128a (v1.2) encrypt [tuned]

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 1,106 | [1,088, 1,112] | n/a | n/a | n/a |
| 1 | 1,098 | [1,088, 1,103] | 1098 | 2192 | [2172, 2202] |
| 8 | 1,086 | [1,079, 1,092] | 136 | 271 | [269, 273] |
| 16 | 1,230 | [1,222, 1,241] | 76.9 | 153 | [152, 155] |
| 32 | 1,384 | [1,377, 1,394] | 43.3 | 86.3 | [85.9, 87.0] |
| 64 | 2,088 | [2,065, 2,112] | 32.6 | 65.1 | [64.4, 65.9] |
| 256 | 3,616 | [3,602, 3,668] | 14.1 | 28.2 | [28.1, 28.6] |
| 1024 | 9,880 | [9,848, 9,985] | 9.65 | 19.3 | [19.2, 19.5] |
| 1536 | 13,966 | [13,934, 14,051] | 9.09 | 18.1 | [18.1, 18.3] |
| 16384 | 132,907 | [132,474, 133,170] | 8.11 | 16.2 | [16.1, 16.2] |

#### Ascon-128a (v1.2) decrypt [tuned]

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 944.3 | [943.0, 945.2] | n/a | n/a | n/a |
| 1 | 954.4 | [953.2, 962.0] | 954 | 1905 | [1903, 1920] |
| 8 | 968.4 | [966.6, 969.8] | 121 | 242 | [241, 242] |
| 16 | 1,091 | [1,090, 1,095] | 68.2 | 136 | [136, 137] |
| 32 | 1,227 | [1,225, 1,229] | 38.3 | 76.5 | [76.4, 76.6] |
| 64 | 1,470 | [1,467, 1,471] | 23.0 | 45.8 | [45.8, 45.9] |
| 256 | 3,246 | [3,226, 3,273] | 12.7 | 25.3 | [25.2, 25.5] |
| 1024 | 9,141 | [9,120, 9,172] | 8.93 | 17.8 | [17.8, 17.9] |
| 1536 | 13,105 | [13,077, 13,167] | 8.53 | 17.0 | [17.0, 17.1] |
| 16384 | 130,633 | [130,266, 130,842] | 7.97 | 15.9 | [15.9, 15.9] |

#### Ascon-AEAD128 (SP 800-232) encrypt [tuned]

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 1,123 | [1,118, 1,133] | n/a | n/a | n/a |
| 1 | 1,130 | [1,126, 1,141] | 1130 | 2255 | [2248, 2278] |
| 8 | 1,133 | [1,125, 1,142] | 142 | 283 | [281, 285] |
| 16 | 1,272 | [1,269, 1,288] | 79.5 | 159 | [158, 161] |
| 32 | 1,423 | [1,416, 1,435] | 44.5 | 88.8 | [88.4, 89.5] |
| 64 | 2,099 | [2,089, 2,156] | 32.8 | 65.5 | [65.2, 67.2] |
| 256 | 3,684 | [3,666, 3,752] | 14.4 | 28.7 | [28.6, 29.3] |
| 1024 | 9,972 | [9,945, 10,064] | 9.74 | 19.4 | [19.4, 19.6] |
| 1536 | 14,134 | [14,102, 14,217] | 9.20 | 18.4 | [18.3, 18.5] |
| 16384 | 133,287 | [132,981, 133,835] | 8.14 | 16.2 | [16.2, 16.3] |

#### Ascon-Hash (v1.2) [tuned]

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 883.2 | [874.5, 883.7] | n/a | n/a | n/a |
| 1 | 875.5 | [873.0, 884.5] | 875 | 1748 | [1743, 1766] |
| 8 | 1,015 | [1,014, 1,015] | 127 | 253 | [253, 253] |
| 16 | 1,156 | [1,155, 1,160] | 72.2 | 144 | [144, 145] |
| 32 | 1,448 | [1,447, 1,450] | 45.2 | 90.3 | [90.3, 90.4] |
| 64 | 2,340 | [2,332, 2,351] | 36.6 | 73.0 | [72.8, 73.3] |
| 256 | 5,780 | [5,760, 5,808] | 22.6 | 45.1 | [44.9, 45.3] |
| 1024 | 19,225 | [19,191, 19,275] | 18.8 | 37.5 | [37.4, 37.6] |
| 1536 | 28,154 | [28,120, 28,257] | 18.3 | 36.6 | [36.5, 36.7] |
| 16384 | 288,478 | [288,199, 288,818] | 17.6 | 35.1 | [35.1, 35.2] |

#### Ascon-Hash256 (SP 800-232) [tuned]

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 903.0 | [902.0, 910.0] | n/a | n/a | n/a |
| 1 | 909.5 | [908.1, 910.5] | 910 | 1816 | [1813, 1817] |
| 8 | 1,051 | [1,040, 1,052] | 131 | 262 | [259, 262] |
| 16 | 1,180 | [1,179, 1,181] | 73.7 | 147 | [147, 147] |
| 32 | 1,474 | [1,472, 1,474] | 46.0 | 91.9 | [91.8, 91.9] |
| 64 | 2,377 | [2,373, 2,390] | 37.1 | 74.1 | [74.0, 74.5] |
| 256 | 5,827 | [5,814, 5,852] | 22.8 | 45.4 | [45.3, 45.6] |
| 1024 | 19,462 | [19,358, 19,497] | 19.0 | 37.9 | [37.7, 38.0] |
| 1536 | 28,255 | [28,198, 28,333] | 18.4 | 36.7 | [36.6, 36.8] |
| 16384 | 288,728 | [288,490, 289,044] | 17.6 | 35.2 | [35.1, 35.2] |

#### Ascon-128a (v1.2) encrypt, NO-OP permutation (mode layer only)

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 794.9 | [791.3, 798.6] | n/a | n/a | n/a |
| 1 | 807.1 | [801.7, 811.7] | 807 | 1611 | [1600, 1620] |
| 8 | 792.6 | [788.8, 800.7] | 99.1 | 198 | [197, 200] |
| 16 | 851.7 | [847.6, 856.6] | 53.2 | 106 | [106, 107] |
| 32 | 924.9 | [921.9, 930.5] | 28.9 | 57.7 | [57.5, 58.0] |
| 64 | 1,453 | [1,444, 1,477] | 22.7 | 45.3 | [45.0, 46.1] |
| 256 | 2,243 | [2,228, 2,277] | 8.76 | 17.5 | [17.4, 17.8] |
| 1024 | 4,522 | [4,498, 4,536] | 4.42 | 8.82 | [8.77, 8.84] |
| 1536 | 6,065 | [6,039, 6,099] | 3.95 | 7.88 | [7.85, 7.93] |
| 16384 | 49,437 | [49,358, 49,664] | 3.02 | 6.02 | [6.01, 6.05] |

#### Node aes-128-gcm encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 2,961 | [2,469, 3,002] | n/a | n/a | n/a |
| 1 | 2,434 | [2,410, 3,607] | 2434 | 4859 | [4810, 7200] |
| 8 | 2,420 | [2,404, 3,549] | 303 | 604 | [600, 885] |
| 16 | 3,002 | [2,436, 3,022] | 188 | 374 | [304, 377] |
| 32 | 2,414 | [2,403, 3,611] | 75.5 | 151 | [150, 225] |
| 64 | 3,049 | [2,453, 3,071] | 47.6 | 95.1 | [76.5, 95.8] |
| 256 | 2,614 | [2,525, 4,032] | 10.2 | 20.4 | [19.7, 31.4] |
| 1024 | 3,389 | [2,681, 3,973] | 3.31 | 6.61 | [5.23, 7.75] |
| 1536 | 3,640 | [3,609, 3,659] | 2.37 | 4.73 | [4.69, 4.75] |
| 16384 | 6,378 | [5,982, 6,981] | 0.39 | 0.78 | [0.73, 0.85] |

#### Node chacha20-poly1305 encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 2,760 | [2,701, 2,933] | n/a | n/a | n/a |
| 1 | 3,229 | [2,673, 3,244] | 3229 | 6446 | [5336, 6477] |
| 8 | 3,223 | [2,651, 3,238] | 403 | 804 | [661, 808] |
| 16 | 3,234 | [2,685, 3,270] | 202 | 403 | [335, 408] |
| 32 | 3,257 | [2,658, 3,291] | 102 | 203 | [166, 205] |
| 64 | 3,288 | [2,702, 3,313] | 51.4 | 103 | [84.3, 103] |
| 256 | 2,818 | [2,787, 4,309] | 11.0 | 22.0 | [21.7, 33.6] |
| 1024 | 3,613 | [2,994, 4,262] | 3.53 | 7.04 | [5.84, 8.31] |
| 1536 | 3,214 | [3,202, 5,052] | 2.09 | 4.18 | [4.16, 6.57] |
| 16384 | 9,070 | [8,865, 10,020] | 0.55 | 1.10 | [1.08, 1.22] |

#### Node sha256

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 1,107 | [1,071, 1,359] | n/a | n/a | n/a |
| 1 | 1,405 | [856.1, 1,421] | 1405 | 2805 | [1709, 2837] |
| 8 | 1,387 | [783.0, 1,392] | 173 | 346 | [195, 347] |
| 16 | 1,391 | [789.7, 1,396] | 86.9 | 173 | [98.5, 174] |
| 32 | 787.4 | [781.6, 1,993] | 24.6 | 49.1 | [48.8, 124] |
| 64 | 1,403 | [828.5, 1,412] | 21.9 | 43.8 | [25.8, 44.0] |
| 256 | 894.3 | [881.2, 2,105] | 3.49 | 6.97 | [6.87, 16.4] |
| 1024 | 1,194 | [1,186, 1,203] | 1.17 | 2.33 | [2.31, 2.35] |
| 1536 | 1,398 | [1,388, 2,598] | 0.91 | 1.82 | [1.80, 3.38] |
| 16384 | 7,323 | [7,300, 7,363] | 0.45 | 0.89 | [0.89, 0.90] |

### 5c. TypeScript vs C slowdown (cycles/byte, TS / C)

C has no 16384 B measurement; for that column the C "long" (2048 B) value is used, as the per-byte cost has flattened out by then.

| Function | Size (B) | TS cpb | C opt64 cpb | TS / opt64 | C ref cpb | TS / ref |
|---|---|---|---|---|---|---|
| Ascon-128 encrypt | 64 | 464 | 4.4 | 105x | 5.9 | 78.6x |
| Ascon-128 encrypt | 1536 | 414 | 3.0 | 138x | 4.0 | 103x |
| Ascon-128 encrypt | 16384 (C: 2048) | 434 | 3.0 | 145x | 3.9 | 111x |
| Ascon-128a encrypt | 64 | 362 | 3.4 | 106x | 4.9 | 73.9x |
| Ascon-128a encrypt | 1536 | 260 | 2.1 | 124x | 3.0 | 86.8x |
| Ascon-128a encrypt | 16384 (C: 2048) | 287 | 2.0 | 144x | 3.0 | 95.7x |
| Ascon-Hash | 64 | 905 | 8.6 | 105x | 10.5 | 86.2x |
| Ascon-Hash | 1536 | 824 | 5.9 | 140x | 6.7 | 123x |
| Ascon-Hash | 16384 (C: 2048) | 819 | 5.8 | 141x | 6.6 | 124x |

### 5d. Ascon (TypeScript) vs Node native AES-128-GCM and ChaCha20-Poly1305

Node's ciphers are native OpenSSL code (AES uses AES-NI hardware instructions); each call includes `createCipheriv` setup. Ratios > 1 mean the TypeScript Ascon call is slower.

| Size (B) | Ascon-128 ns | Ascon-AEAD128 ns | AES-128-GCM ns | ChaCha20-Poly1305 ns | AEAD128 / GCM | AEAD128 / ChaCha | Hash256 / SHA-256 |
|---|---|---|---|---|---|---|---|
| 0 | 5,082 | 5,176 | 2,961 | 2,760 | 1.75x | 1.88x | 9.37x |
| 1 | 5,107 | 5,211 | 2,434 | 3,229 | 2.14x | 1.61x | 7.36x |
| 8 | 6,236 | 5,196 | 2,420 | 3,223 | 2.15x | 1.61x | 9.02x |
| 16 | 7,319 | 6,665 | 3,002 | 3,234 | 2.22x | 2.06x | 10.5x |
| 32 | 9,623 | 8,206 | 2,414 | 3,257 | 3.40x | 2.52x | 24.0x |
| 64 | 14,864 | 11,660 | 3,049 | 3,288 | 3.82x | 3.55x | 20.7x |
| 256 | 45,632 | 31,049 | 2,614 | 2,818 | 11.9x | 11.0x | 106x |
| 1024 | 202,686 | 126,637 | 3,389 | 3,613 | 37.4x | 35.0x | 349x |
| 1536 | 318,208 | 199,832 | 3,640 | 3,214 | 54.9x | 62.2x | 453x |
| 16384 | 3,559,775 | 2,345,889 | 6,378 | 9,070 | 368x | 259x | 917x |

Same comparison with the **tuned** permutation:

| Size (B) | Ascon-AEAD128 [tuned] ns | AES-128-GCM ns | ChaCha20-Poly1305 ns | AEAD128 [tuned] / GCM | AEAD128 [tuned] / ChaCha | Hash256 [tuned] / SHA-256 |
|---|---|---|---|---|---|---|
| 0 | 1,123 | 2,961 | 2,760 | 0.38x | 0.41x | 0.82x |
| 1 | 1,130 | 2,434 | 3,229 | 0.46x | 0.35x | 0.65x |
| 8 | 1,133 | 2,420 | 3,223 | 0.47x | 0.35x | 0.76x |
| 16 | 1,272 | 3,002 | 3,234 | 0.42x | 0.39x | 0.85x |
| 32 | 1,423 | 2,414 | 3,257 | 0.59x | 0.44x | 1.87x |
| 64 | 2,099 | 3,049 | 3,288 | 0.69x | 0.64x | 1.69x |
| 256 | 3,684 | 2,614 | 2,818 | 1.41x | 1.31x | 6.52x |
| 1024 | 9,972 | 3,389 | 3,613 | 2.94x | 2.76x | 16.3x |
| 1536 | 14,134 | 3,640 | 3,214 | 3.88x | 4.40x | 20.2x |
| 16384 | 133,287 | 6,378 | 9,070 | 20.9x | 14.7x | 39.4x |

### 5e. Readable vs tuned permutation: full operations (median ns/call)

Same mode code (src/aead.ts, src/hash.ts, unchanged); only the injected permutation differs. Speedup = readable / tuned.

| Operation | Size (B) | readable ns | tuned ns | speedup |
|---|---|---|---|---|
| Ascon-128 encrypt | 0 | 5,082 | 1,080 | 4.70x |
| Ascon-128 encrypt | 1 | 5,107 | 1,062 | 4.81x |
| Ascon-128 encrypt | 8 | 6,236 | 1,124 | 5.55x |
| Ascon-128 encrypt | 16 | 7,319 | 1,223 | 5.98x |
| Ascon-128 encrypt | 32 | 9,623 | 1,401 | 6.87x |
| Ascon-128 encrypt | 64 | 14,864 | 2,231 | 6.66x |
| Ascon-128 encrypt | 256 | 45,632 | 4,329 | 10.5x |
| Ascon-128 encrypt | 1024 | 202,686 | 12,832 | 15.8x |
| Ascon-128 encrypt | 1536 | 318,208 | 18,528 | 17.2x |
| Ascon-128 encrypt | 16384 | 3,559,775 | 180,798 | 19.7x |
| Ascon-128 decrypt | 0 | 4,761 | 882.8 | 5.39x |
| Ascon-128 decrypt | 1 | 4,758 | 914.3 | 5.20x |
| Ascon-128 decrypt | 8 | 5,856 | 988.6 | 5.92x |
| Ascon-128 decrypt | 16 | 6,902 | 1,084 | 6.37x |
| Ascon-128 decrypt | 32 | 9,104 | 1,251 | 7.28x |
| Ascon-128 decrypt | 64 | 13,796 | 1,594 | 8.65x |
| Ascon-128 decrypt | 256 | 44,655 | 3,953 | 11.3x |
| Ascon-128 decrypt | 1024 | 201,371 | 12,306 | 16.4x |
| Ascon-128 decrypt | 1536 | 315,997 | 17,871 | 17.7x |
| Ascon-128 decrypt | 16384 | 3,560,544 | 188,785 | 18.9x |
| Ascon-128a encrypt | 0 | 5,238 | 1,106 | 4.74x |
| Ascon-128a encrypt | 1 | 5,219 | 1,098 | 4.75x |
| Ascon-128a encrypt | 8 | 5,190 | 1,086 | 4.78x |
| Ascon-128a encrypt | 16 | 6,620 | 1,230 | 5.38x |
| Ascon-128a encrypt | 32 | 8,140 | 1,384 | 5.88x |
| Ascon-128a encrypt | 64 | 11,605 | 2,088 | 5.56x |
| Ascon-128a encrypt | 256 | 30,809 | 3,616 | 8.52x |
| Ascon-128a encrypt | 1024 | 125,504 | 9,880 | 12.7x |
| Ascon-128a encrypt | 1536 | 200,311 | 13,966 | 14.3x |
| Ascon-128a encrypt | 16384 | 2,356,702 | 132,907 | 17.7x |
| Ascon-128a decrypt | 0 | 4,849 | 944.3 | 5.14x |
| Ascon-128a decrypt | 1 | 4,879 | 954.4 | 5.11x |
| Ascon-128a decrypt | 8 | 4,861 | 968.4 | 5.02x |
| Ascon-128a decrypt | 16 | 6,228 | 1,091 | 5.71x |
| Ascon-128a decrypt | 32 | 7,633 | 1,227 | 6.22x |
| Ascon-128a decrypt | 64 | 10,576 | 1,470 | 7.20x |
| Ascon-128a decrypt | 256 | 29,910 | 3,246 | 9.21x |
| Ascon-128a decrypt | 1024 | 124,488 | 9,141 | 13.6x |
| Ascon-128a decrypt | 1536 | 198,179 | 13,105 | 15.1x |
| Ascon-128a decrypt | 16384 | 2,344,269 | 130,633 | 17.9x |
| Ascon-Hash | 0 | 10,251 | 883.2 | 11.6x |
| Ascon-Hash | 1 | 10,422 | 875.5 | 11.9x |
| Ascon-Hash | 8 | 12,617 | 1,015 | 12.4x |
| Ascon-Hash | 16 | 14,519 | 1,156 | 12.6x |
| Ascon-Hash | 32 | 19,007 | 1,448 | 13.1x |
| Ascon-Hash | 64 | 29,011 | 2,340 | 12.4x |
| Ascon-Hash | 256 | 95,473 | 5,780 | 16.5x |
| Ascon-Hash | 1024 | 416,831 | 19,225 | 21.7x |
| Ascon-Hash | 1536 | 633,795 | 28,154 | 22.5x |
| Ascon-Hash | 16384 | 6,719,894 | 288,478 | 23.3x |
| Ascon-AEAD128 encrypt | 0 | 5,176 | 1,123 | 4.61x |
| Ascon-AEAD128 encrypt | 1 | 5,211 | 1,130 | 4.61x |
| Ascon-AEAD128 encrypt | 8 | 5,196 | 1,133 | 4.59x |
| Ascon-AEAD128 encrypt | 16 | 6,665 | 1,272 | 5.24x |
| Ascon-AEAD128 encrypt | 32 | 8,206 | 1,423 | 5.77x |
| Ascon-AEAD128 encrypt | 64 | 11,660 | 2,099 | 5.55x |
| Ascon-AEAD128 encrypt | 256 | 31,049 | 3,684 | 8.43x |
| Ascon-AEAD128 encrypt | 1024 | 126,637 | 9,972 | 12.7x |
| Ascon-AEAD128 encrypt | 1536 | 199,832 | 14,134 | 14.1x |
| Ascon-AEAD128 encrypt | 16384 | 2,345,889 | 133,287 | 17.6x |
| Ascon-Hash256 | 0 | 10,371 | 903.0 | 11.5x |
| Ascon-Hash256 | 1 | 10,343 | 909.5 | 11.4x |
| Ascon-Hash256 | 8 | 12,512 | 1,051 | 11.9x |
| Ascon-Hash256 | 16 | 14,661 | 1,180 | 12.4x |
| Ascon-Hash256 | 32 | 18,930 | 1,474 | 12.8x |
| Ascon-Hash256 | 64 | 29,040 | 2,377 | 12.2x |
| Ascon-Hash256 | 256 | 94,464 | 5,827 | 16.2x |
| Ascon-Hash256 | 1024 | 416,348 | 19,462 | 21.4x |
| Ascon-Hash256 | 1536 | 632,677 | 28,255 | 22.4x |
| Ascon-Hash256 | 16384 | 6,718,450 | 288,728 | 23.3x |

### 5f. TypeScript (tuned) vs C slowdown (cycles/byte, TS / C)

As in 5c, the C "long" (2048 B) value is used for the 16384 B column.

| Function | Size (B) | TS tuned cpb | C opt64 cpb | TS / opt64 | C ref cpb | TS / ref |
|---|---|---|---|---|---|---|
| Ascon-128 encrypt | 64 | 69.6 | 4.4 | 15.8x | 5.9 | 11.8x |
| Ascon-128 encrypt | 1536 | 24.1 | 3.0 | 8.03x | 4.0 | 6.02x |
| Ascon-128 encrypt | 16384 (C: 2048) | 22.0 | 3.0 | 7.34x | 3.9 | 5.65x |
| Ascon-128a encrypt | 64 | 65.1 | 3.4 | 19.2x | 4.9 | 13.3x |
| Ascon-128a encrypt | 1536 | 18.1 | 2.1 | 8.64x | 3.0 | 6.05x |
| Ascon-128a encrypt | 16384 (C: 2048) | 16.2 | 2.0 | 8.10x | 3.0 | 5.40x |
| Ascon-Hash | 64 | 73.0 | 8.6 | 8.49x | 10.5 | 6.95x |
| Ascon-Hash | 1536 | 36.6 | 5.9 | 6.20x | 6.7 | 5.46x |
| Ascon-Hash | 16384 (C: 2048) | 35.1 | 5.8 | 6.06x | 6.6 | 5.33x |

### 5g. Permutation vs mode layer (Ascon-128a encrypt)

The case `ascon128a-v12-encrypt-noperm` runs the same encryption with a **no-op permutation**, so it measures the mode layer alone (word loads/stores, padding copies, output buffers, input validation). Mode-layer share = no-op time / full time. Profiles and allocation counts for 1536 B: `reports/perf-diagnosis.md`.

| Size (B) | mode layer only ns | full, readable ns | mode share (readable) | full, tuned ns | mode share (tuned) |
|---|---|---|---|---|---|
| 0 | 794.9 | 5,238 | 15.2 % | 1,106 | 71.9 % |
| 1 | 807.1 | 5,219 | 15.5 % | 1,098 | 73.5 % |
| 8 | 792.6 | 5,190 | 15.3 % | 1,086 | 73.0 % |
| 16 | 851.7 | 6,620 | 12.9 % | 1,230 | 69.3 % |
| 32 | 924.9 | 8,140 | 11.4 % | 1,384 | 66.8 % |
| 64 | 1,453 | 11,605 | 12.5 % | 2,088 | 69.6 % |
| 256 | 2,243 | 30,809 | 7.28 % | 3,616 | 62.0 % |
| 1024 | 4,522 | 125,504 | 3.60 % | 9,880 | 45.8 % |
| 1536 | 6,065 | 200,311 | 3.03 % | 13,966 | 43.4 % |
| 16384 | 49,437 | 2,356,702 | 2.10 % | 132,907 | 37.2 % |

### 5h. Estimated core cycles/byte

**Estimate, not a measurement.** Method: estimated core cycles/byte = TSC cycles/byte x (core GHz / TSC GHz) = TSC cycles/byte x (5.002 / 2.00) = TSC cycles/byte x **2.51**. The core GHz is the effective frequency of logical CPU 2 measured by the core probe in WSL (dependent add chain). This assumes the benchmark ran at that same frequency throughout; with turbo boost the real frequency can vary, and the TypeScript side ran on Windows, where the core frequency was not measured directly (the probe shows its CPU is in the fast group).

| Algorithm | 1 | 8 | 16 | 32 | 64 | 1536 | long (2048) |
|---|---|---|---|---|---|---|---|
| Ascon-128 (C ref) | 331 | 50.4 | 30.1 | 19.8 | 14.8 | 10.0 | 9.77 |
| Ascon-128 (C opt64) | 245 | 35.8 | 21.5 | 14.5 | 11.0 | 7.52 | 7.52 |
| Ascon-128a (C ref) | 330 | 41.6 | 26.8 | 17.0 | 12.3 | 7.52 | 7.52 |
| Ascon-128a (C opt64) | 247 | 37.3 | 19.8 | 12.3 | 8.52 | 5.26 | 5.01 |
| Ascon-Hash (C ref) | 637 | 96.0 | 56.4 | 36.3 | 26.3 | 16.8 | 16.5 |
| Ascon-Hash (C opt64) | 484 | 71.7 | 43.1 | 28.8 | 21.5 | 14.8 | 14.5 |

TypeScript, tuned permutation (estimated core cycles/byte):

| Function | 1 | 64 | 1536 | 16384 |
|---|---|---|---|---|
| Ascon-128 encrypt | 5310 | 174 | 60.3 | 55.2 |
| Ascon-128 decrypt | 4573 | 125 | 58.2 | 57.6 |
| Ascon-128a encrypt | 5494 | 163 | 45.5 | 40.6 |
| Ascon-128a decrypt | 4774 | 115 | 42.7 | 39.9 |
| Ascon-Hash | 4379 | 183 | 91.7 | 88.1 |
| Ascon-AEAD128 encrypt | 5651 | 164 | 46.0 | 40.7 |
| Ascon-Hash256 | 4549 | 186 | 92.0 | 88.1 |

## 6. Limitations

- **rdtsc reference cycles.** getcycles reads the time-stamp counter, which ticks at a constant reference frequency (1996.205 MHz here), not at the actual core clock. With turbo boost the core runs faster than the TSC, so these "cycles" understate real core cycles. TypeScript cycles/byte are converted with the same TSC frequency, so C and TypeScript use the same unit, but neither is a true core-cycle count.
- **Turbo boost was not disabled**, and the operating system controls the core frequency. Clock speed can differ between runs and between the C and TypeScript runs.
- **Hybrid CPU.** The Ryzen AI 9 HX 370 mixes Zen 5 and Zen 5c cores. Evidence from the core probe: on Windows, logical CPU 2 is in the fast group (CPUs 0, 1, 2, 3, 4, 5, 6, 7), so the TypeScript run used a fast core. In WSL every logical CPU ran at 5.00-5.09 GHz, i.e. like a fast core. Windows and WSL CPU numbers are NOT the same physical core: WSL's CPUs are virtual processors scheduled by Hyper-V, so the C and TypeScript runs used the same core TYPE (by the probe's evidence) but not necessarily the same physical core.
- **WSL2 virtualization.** The C baseline runs inside a Hyper-V virtual machine (lscpu: hypervisor vendor Microsoft). Scheduling and timer behaviour can differ from bare-metal Linux.
- **Windows background noise.** Other processes, power management and interrupts were not controlled. The IQR and the C run-to-run spread show how large this noise was.
- **JIT warm-up.** TypeScript runs as JavaScript under V8's JIT. Results are for warmed-up, optimized code; cold-start performance (first calls) is much slower and is not measured.
- **createCipheriv overhead.** Each Node AEAD call creates a new cipher object, which dominates for short messages. That is how a one-message-at-a-time application would use the API, but it is not the raw cipher speed.
- **Node crypto is native code.** AES-128-GCM, ChaCha20-Poly1305 and SHA-256 run as OpenSSL C/assembly, and AES uses the AES-NI hardware instructions. The comparison is "TypeScript Ascon vs native library", not "Ascon vs AES as algorithms".
- **Message lengths differ slightly.** getcycles' "long" is 2048 bytes; the TypeScript "long" is 16384 bytes.
- **Two TypeScript permutations.** The readable permutation (Milestones 1-3) is measured unchanged; the tuned one (src/permutation.tuned.ts) is a separate implementation from the same specification, verified against the readable one and all 5,317 official KATs. The mode layer (src/aead.ts, src/hash.ts) is the same, untuned code for both.
- **Estimated core cycles** (5h) rest on one measured frequency and assume it stayed constant during the benchmarks.
- **Power settings** were set by hand and are recorded as stated, not measured: plugged in; G-Helper Turbo; iGPU only; Windows Energy Saver off; Windows power mode Best performance (as stated by the operator, not measured).

## 7. No security claims

These are speed measurements only. Nothing here claims or tests constant-time execution or resistance to timing, power or other side-channel attacks. JavaScript cannot guarantee constant-time execution, and the TypeScript code is for correctness checking and benchmarking only.
