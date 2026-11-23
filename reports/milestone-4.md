# Milestone 4 report: performance benchmarks

Generated: 2026-11-23T17:14:22.828Z (from the result files in `bench/results/`)

All measured numbers below are read from `bench/results/c/*` (ascon-c `getcycles`) and `bench/results/ts/*` (TypeScript and Node built-in crypto). The only hand-typed numbers are the paper's Table 19 values, labelled as such.

## 1. Environment

### C baseline (WSL2)

| Item | Value |
|---|---|
| Timestamp | 2026-11-24 01:14:12 PST (UTC+08:00) |
| Kernel | `Linux PRIME 6.6.87.2-microsoft-standard-WSL2 #1 SMP PREEMPT_DYNAMIC Thu Jun  5 18:30:46 UTC 2025 x86_64 x86_64 x86_64 GNU/Linux` |
| CPU (lscpu) | AMD Ryzen AI 9 HX 370 w/ Radeon 890M |
| Compiler | gcc (Ubuntu 13.3.0-6ubuntu2~24.04.1) 13.3.0 |
| CMake | cmake version 3.28.3 |
| ascon-c | https://github.com/ascon/ascon-c, tag `v1.2.8`, commit `b359dc54e323608008d859d54158570437a40425` |
| CMake options | `-DCMAKE_BUILD_TYPE=Release -DVERSION_LIST=v12 -DALG_LIST=ascon128;ascon128a;asconhash -DIMPL_LIST=ref;opt64 -DTEST_LIST=genkat;getcycles` |
| Compiler flags (opt64 aead.c) | `-O3 -DNDEBUG -std=c99 -O2 -fomit-frame-pointer -march=native -mtune=native` |
| C correctness gate | ascon-c genkat ctest (compares with the official KATs): 100% tests passed, 0 tests failed out of 6 |
| Pinning | taskset -c 2 (logical CPU 2) |
| Runs per binary | 5 |
| Timer | rdtsc (tests/cpucycles.h: __rdtsc), i.e. reference TSC cycles at a constant frequency, not core clock cycles |
| TSC frequency | 1996.197 MHz (source: dmesg: tsc: Detected 1996.197 MHz processor) |

Note on flags: CMake's Release defaults (`-O3 -DNDEBUG`) come first and ascon-c's own `REL_FLAGS` (`-std=c99 -O2 -fomit-frame-pointer -march=native -mtune=native`) come after them. GCC uses the last `-O` option, so the effective optimization level is `-O2`, as ascon-c intends.

### TypeScript and Node built-in crypto (Windows)

| Item | Value |
|---|---|
| Timestamp | 2026-11-23T17:05:33.152Z (local time zone Asia/Manila, UTC+8) |
| OS | Windows 11 Home 10.0.26300 (win32 x64) |
| CPU | AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 logical CPUs) |
| Node.js / V8 / OpenSSL | v24.16.0 / 13.6.233.17-node.49 / 3.5.6 |
| Run under | plain `node` on compiled JavaScript (`dist-bench/`, built by `tsc -p tsconfig.bench.json`), no TypeScript loader |
| Pinning | cmd.exe start /affinity 4; requested CPU 2 (mask 0x4); verified mask 0x4 (read back via PowerShell ProcessorAffinity): pinned as requested |
| Git commit | `4e1064988d6e1f8504595e54dba6b5b78a23d1e9` (working tree had uncommitted changes) |
| Samples | 30 per case, each at least 50 ms (batch size calibrated) |
| Warm-up | at least 10000 calls and at least 1000 ms per case (capped at 10000 ms) |
| Timer | process.hrtime.bigint() |
| Statistics | median and quartiles (linear interpolation (type 7)) |
| TSC GHz used for cycles/byte | 1.996197 (from bench/results/c/environment.txt (dmesg: tsc: Detected 1996.197 MHz processor)) |
| Correctness checks before timing | p^12 (Uint32 and BigInt): Milestone 1 self-test; Ascon-128 encrypt + decrypt: KAT Count = 1057; Ascon-128 encrypt + decrypt: KAT Count = 1089; Ascon-128a encrypt + decrypt: KAT Count = 1057; Ascon-128a encrypt + decrypt: KAT Count = 1089; Ascon-AEAD128 encrypt + decrypt: KAT Count = 1057; Ascon-AEAD128 encrypt + decrypt: KAT Count = 1089; Ascon-Hash (v1.2): KAT Count = 1; Ascon-Hash (v1.2): KAT Count = 1025; Ascon-Hash256 (SP 800-232): KAT Count = 1; Ascon-Hash256 (SP 800-232): KAT Count = 1025; Ascon AEAD round trips on the benchmark inputs (10 sizes, 3 variants); aes-128-gcm and chacha20-poly1305 round trips (10 sizes); sha256('abc') known answer |
| Sink (proves results were consumed) | 116 |

### Commands to reproduce

```bash
npm install
npm run typecheck && npm test && npm run kat:verify   # correctness gate
npm run bench:c            # C baseline in WSL Ubuntu (clones/builds ascon-c under ~/ascon-bench)
npm run bench:ts           # TypeScript + Node crypto, pinned to logical CPU 2
npm run report:m4          # this report
```

## 2. C baseline (ascon-c v1.2.8), cycles/byte, Table 19 layout

Each cell is the **median over the 5 runs** of getcycles' own per-run median (getcycles times 16 repetitions per length). Cycles are **rdtsc reference cycles** at the TSC frequency above, not core clock cycles. "long" is getcycles' largest length, 2048 bytes. AEAD = encryption only, empty associated data.

| Algorithm | Impl | 1 | 8 | 16 | 32 | 64 | 1536 | long (2048) |
|---|---|---|---|---|---|---|---|---|
| Ascon-128 | ref | 133 | 20.5 | 12.2 | 8.1 | 6.1 | 4.1 | 4.1 |
| Ascon-128 | opt64 | 103 | 15.1 | 9.1 | 6.1 | 4.6 | 3.2 | 3.1 |
| Ascon-128a | ref | 140 | 17.5 | 11.3 | 7.2 | 5.1 | 3.2 | 3.1 |
| Ascon-128a | opt64 | 104 | 15.7 | 8.4 | 5.2 | 3.7 | 2.2 | 2.1 |
| Ascon-Hash | ref | 254 | 38.2 | 22.5 | 14.5 | 10.5 | 6.6 | 6.6 |
| Ascon-Hash | opt64 | 193 | 28.6 | 17.2 | 11.4 | 8.6 | 5.9 | 5.8 |

Run-to-run spread (smallest - largest per-run median across the 5 runs):

| Algorithm | Impl | 1 | 8 | 16 | 32 | 64 | 1536 | long (2048) |
|---|---|---|---|---|---|---|---|---|
| Ascon-128 | ref | 133-133 | 20.5-20.7 | 12.2-12.4 | 8.1-8.2 | 6.1-6.1 | 4.1-4.1 | 4.1-4.1 |
| Ascon-128 | opt64 | 103-103 | 15.1-15.1 | 9.1-9.1 | 6.1-6.1 | 4.6-4.6 | 3.2-3.2 | 3.1-3.1 |
| Ascon-128a | ref | 140-140 | 17.5-17.6 | 11.3-11.3 | 7.2-7.2 | 5.1-5.1 | 3.2-3.2 | 3.1-3.1 |
| Ascon-128a | opt64 | 104-104 | 12.4-15.7 | 8.4-8.4 | 5.2-5.2 | 3.7-3.7 | 2.2-2.2 | 2.1-2.1 |
| Ascon-Hash | ref | 253-268 | 38.1-40.3 | 22.4-23.5 | 14.5-15.1 | 10.5-10.8 | 6.6-6.8 | 6.6-6.8 |
| Ascon-Hash | opt64 | 193-193 | 28.6-28.7 | 17.1-17.2 | 11.4-11.5 | 8.6-8.6 | 5.8-5.9 | 5.8-5.8 |

For comparison, the same table using getcycles' per-run **minimum** (median over the 5 runs); ascon-c's own summary row uses the minimum:

| Algorithm | Impl | 1 | 8 | 16 | 32 | 64 | 1536 | long (2048) |
|---|---|---|---|---|---|---|---|---|
| Ascon-128 | ref | 133 | 20.5 | 12.2 | 8.1 | 6.0 | 4.1 | 4.1 |
| Ascon-128 | opt64 | 103 | 15.1 | 9.1 | 6.1 | 4.6 | 3.1 | 3.1 |
| Ascon-128a | ref | 140 | 17.5 | 11.3 | 7.2 | 5.1 | 3.1 | 3.1 |
| Ascon-128a | opt64 | 104 | 12.3 | 8.3 | 5.2 | 3.6 | 2.2 | 2.1 |
| Ascon-Hash | ref | 253 | 38.1 | 22.5 | 14.5 | 10.5 | 6.6 | 6.6 |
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

| Ratio | Paper (Table 19) | C opt64 | C ref | TypeScript |
|---|---|---|---|---|
| (i) Ascon-128: 1 B cost / long cost | 32.2 | 33.3 | 32.4 | 22.8 |
| (i) Ascon-128a: 1 B cost / long cost | 46.8 | 49.6 | 45.1 | 35.3 |
| (ii) Ascon-128 long / Ascon-128a long | 1.46 | 1.48 | 1.32 | 1.52 |
| (iii) Ascon-Hash long / Ascon-128 long | ~2 (approx., verify) | 1.87 | 1.61 | 1.88 |

## 5. TypeScript and Node built-in crypto

ns/call = median over the samples, IQR = [Q1, Q3]. cycles/byte = ns/byte x TSC GHz (1.996197 GHz), i.e. **TSC-equivalent** cycles, the same unit as the C table.

### 5a. Permutation p^12 only

| Implementation | median ns/call | IQR ns [Q1, Q3] | TSC cycles/call |
|---|---|---|---|
| p^12 permutation, Uint32Array (optimized) | 3,233 | [3,229, 3,236] | 6453 |
| p^12 permutation, BigInt (naive reference) | 12,488 | [12,448, 12,507] | 24928 |

**Speedup of the Uint32Array version over BigInt: 3.86x** (ratio of medians).

### 5b. Full operations, every function and size

#### Ascon-128 (v1.2) encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 4,949 | [4,938, 4,957] | n/a | n/a | n/a |
| 1 | 4,992 | [4,984, 5,008] | 4992 | 9965 | [9949, 9996] |
| 8 | 6,162 | [6,149, 6,176] | 770 | 1538 | [1534, 1541] |
| 16 | 7,253 | [7,239, 7,267] | 453 | 905 | [903, 907] |
| 32 | 9,511 | [9,499, 9,536] | 297 | 593 | [593, 595] |
| 64 | 14,797 | [14,770, 14,847] | 231 | 462 | [461, 463] |
| 256 | 45,496 | [45,403, 45,554] | 178 | 355 | [354, 355] |
| 1024 | 203,953 | [203,383, 204,340] | 199 | 398 | [396, 398] |
| 1536 | 319,101 | [318,571, 319,647] | 208 | 415 | [414, 415] |
| 16384 | 3,582,478 | [3,575,070, 3,594,030] | 219 | 436 | [436, 438] |

#### Ascon-128 (v1.2) decrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 4,600 | [4,595, 4,606] | n/a | n/a | n/a |
| 1 | 4,633 | [4,627, 4,641] | 4633 | 9247 | [9237, 9264] |
| 8 | 5,791 | [5,782, 5,805] | 724 | 1445 | [1443, 1448] |
| 16 | 6,854 | [6,844, 6,877] | 428 | 855 | [854, 858] |
| 32 | 9,076 | [9,060, 9,106] | 284 | 566 | [565, 568] |
| 64 | 13,620 | [13,596, 13,655] | 213 | 425 | [424, 426] |
| 256 | 44,784 | [44,663, 44,909] | 175 | 349 | [348, 350] |
| 1024 | 202,929 | [202,444, 203,527] | 198 | 396 | [395, 397] |
| 1536 | 317,707 | [317,259, 318,600] | 207 | 413 | [412, 414] |
| 16384 | 3,585,081 | [3,582,673, 3,590,523] | 219 | 437 | [437, 437] |

#### Ascon-128a (v1.2) encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 5,060 | [5,053, 5,070] | n/a | n/a | n/a |
| 1 | 5,072 | [5,060, 5,080] | 5072 | 10124 | [10101, 10141] |
| 8 | 5,104 | [5,093, 5,122] | 638 | 1274 | [1271, 1278] |
| 16 | 6,608 | [6,590, 6,626] | 413 | 824 | [822, 827] |
| 32 | 8,062 | [8,055, 8,096] | 252 | 503 | [503, 505] |
| 64 | 11,608 | [11,587, 11,632] | 181 | 362 | [361, 363] |
| 256 | 30,463 | [30,413, 30,549] | 119 | 238 | [237, 238] |
| 1024 | 126,763 | [126,621, 126,940] | 124 | 247 | [247, 247] |
| 1536 | 200,968 | [200,510, 201,193] | 131 | 261 | [261, 261] |
| 16384 | 2,356,545 | [2,352,685, 2,360,201] | 144 | 287 | [287, 288] |

#### Ascon-128a (v1.2) decrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 4,728 | [4,720, 4,737] | n/a | n/a | n/a |
| 1 | 4,757 | [4,744, 4,767] | 4757 | 9497 | [9470, 9516] |
| 8 | 4,759 | [4,753, 4,764] | 595 | 1188 | [1186, 1189] |
| 16 | 6,193 | [6,186, 6,202] | 387 | 773 | [772, 774] |
| 32 | 7,588 | [7,579, 7,599] | 237 | 473 | [473, 474] |
| 64 | 10,487 | [10,474, 10,512] | 164 | 327 | [327, 328] |
| 256 | 29,767 | [29,658, 29,866] | 116 | 232 | [231, 233] |
| 1024 | 124,997 | [124,594, 125,338] | 122 | 244 | [243, 244] |
| 1536 | 200,109 | [199,469, 201,236] | 130 | 260 | [259, 262] |
| 16384 | 2,358,258 | [2,353,264, 2,363,389] | 144 | 287 | [287, 288] |

#### Ascon-AEAD128 (SP 800-232) encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 5,093 | [5,088, 5,110] | n/a | n/a | n/a |
| 1 | 5,136 | [5,128, 5,142] | 5136 | 10252 | [10236, 10265] |
| 8 | 5,170 | [5,156, 5,181] | 646 | 1290 | [1287, 1293] |
| 16 | 6,637 | [6,623, 6,660] | 415 | 828 | [826, 831] |
| 32 | 8,089 | [8,070, 8,112] | 253 | 505 | [503, 506] |
| 64 | 11,689 | [11,665, 11,713] | 183 | 365 | [364, 365] |
| 256 | 30,872 | [30,792, 30,944] | 121 | 241 | [240, 241] |
| 1024 | 126,827 | [126,612, 127,027] | 124 | 247 | [247, 248] |
| 1536 | 202,348 | [201,415, 202,706] | 132 | 263 | [262, 263] |
| 16384 | 2,355,020 | [2,350,761, 2,356,434] | 144 | 287 | [286, 287] |

#### Ascon-Hash (v1.2)

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 10,320 | [10,310, 10,356] | n/a | n/a | n/a |
| 1 | 10,449 | [10,421, 10,479] | 10449 | 20858 | [20803, 20919] |
| 8 | 12,573 | [12,553, 12,615] | 1572 | 3137 | [3132, 3148] |
| 16 | 14,526 | [14,497, 14,590] | 908 | 1812 | [1809, 1820] |
| 32 | 19,075 | [19,012, 19,103] | 596 | 1190 | [1186, 1192] |
| 64 | 29,086 | [29,045, 29,119] | 454 | 907 | [906, 908] |
| 256 | 96,078 | [95,595, 96,374] | 375 | 749 | [745, 751] |
| 1024 | 418,729 | [418,132, 419,463] | 409 | 816 | [815, 818] |
| 1536 | 634,925 | [633,825, 636,522] | 413 | 825 | [824, 827] |
| 16384 | 6,741,988 | [6,731,744, 6,752,006] | 411 | 821 | [820, 823] |

#### Ascon-Hash256 (SP 800-232)

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 10,395 | [10,387, 10,404] | n/a | n/a | n/a |
| 1 | 10,357 | [10,337, 10,373] | 10357 | 20674 | [20636, 20706] |
| 8 | 12,481 | [12,440, 12,508] | 1560 | 3114 | [3104, 3121] |
| 16 | 14,623 | [14,596, 14,657] | 914 | 1824 | [1821, 1829] |
| 32 | 18,992 | [18,948, 19,019] | 593 | 1185 | [1182, 1186] |
| 64 | 29,150 | [29,067, 29,209] | 455 | 909 | [907, 911] |
| 256 | 95,406 | [95,204, 95,598] | 373 | 744 | [742, 745] |
| 1024 | 419,950 | [419,409, 420,273] | 410 | 819 | [818, 819] |
| 1536 | 636,354 | [635,689, 637,474] | 414 | 827 | [826, 828] |
| 16384 | 6,746,850 | [6,740,913, 6,757,094] | 412 | 822 | [821, 823] |

#### Node aes-128-gcm encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 2,842 | [2,807, 3,054] | n/a | n/a | n/a |
| 1 | 2,610 | [2,461, 3,649] | 2610 | 5210 | [4913, 7285] |
| 8 | 3,046 | [2,526, 3,073] | 381 | 760 | [630, 767] |
| 16 | 2,493 | [2,473, 3,633] | 156 | 311 | [309, 453] |
| 32 | 2,472 | [2,457, 3,666] | 77.3 | 154 | [153, 229] |
| 64 | 3,108 | [2,521, 3,129] | 48.6 | 96.9 | [78.6, 97.6] |
| 256 | 3,270 | [2,610, 3,302] | 12.8 | 25.5 | [20.4, 25.7] |
| 1024 | 3,545 | [2,775, 3,576] | 3.46 | 6.91 | [5.41, 6.97] |
| 1536 | 3,755 | [3,684, 3,789] | 2.44 | 4.88 | [4.79, 4.92] |
| 16384 | 6,286 | [6,150, 7,017] | 0.38 | 0.77 | [0.75, 0.85] |

#### Node chacha20-poly1305 encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 2,918 | [2,894, 3,161] | n/a | n/a | n/a |
| 1 | 2,723 | [2,712, 3,880] | 2723 | 5435 | [5413, 7745] |
| 8 | 3,278 | [2,746, 3,313] | 410 | 818 | [685, 827] |
| 16 | 3,297 | [2,757, 3,319] | 206 | 411 | [344, 414] |
| 32 | 3,293 | [2,705, 3,321] | 103 | 205 | [169, 207] |
| 64 | 2,740 | [2,711, 3,958] | 42.8 | 85.5 | [84.5, 123] |
| 256 | 3,579 | [2,935, 3,608] | 14.0 | 27.9 | [22.9, 28.1] |
| 1024 | 3,042 | [3,028, 3,095] | 2.97 | 5.93 | [5.90, 6.03] |
| 1536 | 3,288 | [3,257, 5,160] | 2.14 | 4.27 | [4.23, 6.71] |
| 16384 | 9,192 | [9,081, 9,524] | 0.56 | 1.12 | [1.11, 1.16] |

#### Node sha256

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 1,490 | [876.5, 1,541] | n/a | n/a | n/a |
| 1 | 1,423 | [837.4, 1,440] | 1423 | 2840 | [1672, 2875] |
| 8 | 1,420 | [833.9, 1,434] | 177 | 354 | [208, 358] |
| 16 | 1,420 | [825.3, 1,425] | 88.7 | 177 | [103, 178] |
| 32 | 1,410 | [807.2, 1,417] | 44.1 | 88.0 | [50.4, 88.4] |
| 64 | 1,436 | [850.8, 1,441] | 22.4 | 44.8 | [26.5, 45.0] |
| 256 | 1,513 | [910.3, 1,520] | 5.91 | 11.8 | [7.10, 11.8] |
| 1024 | 1,809 | [1,211, 1,816] | 1.77 | 3.53 | [2.36, 3.54] |
| 1536 | 1,423 | [1,405, 2,648] | 0.93 | 1.85 | [1.82, 3.44] |
| 16384 | 7,346 | [7,338, 7,364] | 0.45 | 0.90 | [0.89, 0.90] |

### 5c. TypeScript vs C slowdown (cycles/byte, TS / C)

C has no 16384 B measurement; for that column the C "long" (2048 B) value is used, as the per-byte cost has flattened out by then.

| Function | Size (B) | TS cpb | C opt64 cpb | TS / opt64 | C ref cpb | TS / ref |
|---|---|---|---|---|---|---|
| Ascon-128 encrypt | 64 | 462 | 4.6 | 100x | 6.1 | 75.7x |
| Ascon-128 encrypt | 1536 | 415 | 3.2 | 130x | 4.1 | 101x |
| Ascon-128 encrypt | 16384 (C: 2048) | 436 | 3.1 | 141x | 4.1 | 106x |
| Ascon-128a encrypt | 64 | 362 | 3.7 | 97.9x | 5.1 | 71.0x |
| Ascon-128a encrypt | 1536 | 261 | 2.2 | 119x | 3.2 | 81.6x |
| Ascon-128a encrypt | 16384 (C: 2048) | 287 | 2.1 | 137x | 3.1 | 92.6x |
| Ascon-Hash | 64 | 907 | 8.6 | 105x | 10.5 | 86.4x |
| Ascon-Hash | 1536 | 825 | 5.9 | 140x | 6.6 | 125x |
| Ascon-Hash | 16384 (C: 2048) | 821 | 5.8 | 142x | 6.6 | 124x |

### 5d. Ascon (TypeScript) vs Node native AES-128-GCM and ChaCha20-Poly1305

Node's ciphers are native OpenSSL code (AES uses AES-NI hardware instructions); each call includes `createCipheriv` setup. Ratios > 1 mean the TypeScript Ascon call is slower.

| Size (B) | Ascon-128 ns | Ascon-AEAD128 ns | AES-128-GCM ns | ChaCha20-Poly1305 ns | AEAD128 / GCM | AEAD128 / ChaCha | Hash256 / SHA-256 |
|---|---|---|---|---|---|---|---|
| 0 | 4,949 | 5,093 | 2,842 | 2,918 | 1.79x | 1.75x | 6.98x |
| 1 | 4,992 | 5,136 | 2,610 | 2,723 | 1.97x | 1.89x | 7.28x |
| 8 | 6,162 | 5,170 | 3,046 | 3,278 | 1.70x | 1.58x | 8.79x |
| 16 | 7,253 | 6,637 | 2,493 | 3,297 | 2.66x | 2.01x | 10.3x |
| 32 | 9,511 | 8,089 | 2,472 | 3,293 | 3.27x | 2.46x | 13.5x |
| 64 | 14,797 | 11,689 | 3,108 | 2,740 | 3.76x | 4.27x | 20.3x |
| 256 | 45,496 | 30,872 | 3,270 | 3,579 | 9.44x | 8.63x | 63.1x |
| 1024 | 203,953 | 126,827 | 3,545 | 3,042 | 35.8x | 41.7x | 232x |
| 1536 | 319,101 | 202,348 | 3,755 | 3,288 | 53.9x | 61.5x | 447x |
| 16384 | 3,582,478 | 2,355,020 | 6,286 | 9,192 | 375x | 256x | 918x |

## 6. Limitations

- **rdtsc reference cycles.** getcycles reads the time-stamp counter, which ticks at a constant reference frequency (1996.197 MHz here), not at the actual core clock. With turbo boost the core runs faster than the TSC, so these "cycles" understate real core cycles. TypeScript cycles/byte are converted with the same TSC frequency, so C and TypeScript use the same unit, but neither is a true core-cycle count.
- **Turbo boost was not disabled**, and the operating system controls the core frequency. Clock speed can differ between runs and between the C and TypeScript runs.
- **Hybrid CPU.** The Ryzen AI 9 HX 370 mixes Zen 5 and Zen 5c cores. Whether logical CPU 2 is a Zen 5 or Zen 5c core is unverified, and WSL's CPU numbering may not map to the same physical core as Windows' numbering, so the C and TypeScript runs may not have used the same core even though both requested logical CPU 2.
- **WSL2 virtualization.** The C baseline runs inside a Hyper-V virtual machine (lscpu: hypervisor vendor Microsoft). Scheduling and timer behaviour can differ from bare-metal Linux.
- **Windows background noise.** Other processes, power management and interrupts were not controlled. The IQR and the C run-to-run spread show how large this noise was.
- **JIT warm-up.** TypeScript runs as JavaScript under V8's JIT. Results are for warmed-up, optimized code; cold-start performance (first calls) is much slower and is not measured.
- **createCipheriv overhead.** Each Node AEAD call creates a new cipher object, which dominates for short messages. That is how a one-message-at-a-time application would use the API, but it is not the raw cipher speed.
- **Node crypto is native code.** AES-128-GCM, ChaCha20-Poly1305 and SHA-256 run as OpenSSL C/assembly, and AES uses the AES-NI hardware instructions. The comparison is "TypeScript Ascon vs native library", not "Ascon vs AES as algorithms".
- **Message lengths differ slightly.** getcycles' "long" is 2048 bytes; the TypeScript "long" is 16384 bytes.
- **Readability-first TypeScript.** The TypeScript implementation was written for clarity and correctness (Milestones 1-3) and has not been performance-tuned; this benchmark measures it as it is.

## 7. No security claims

These are speed measurements only. Nothing here claims or tests constant-time execution or resistance to timing, power or other side-channel attacks. JavaScript cannot guarantee constant-time execution, and the TypeScript code is for correctness checking and benchmarking only.
