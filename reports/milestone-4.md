# Milestone 4 report: performance benchmarks

Generated: 2026-11-23T16:42:10.980Z (from the result files in `bench/results/`)

All measured numbers below are read from `bench/results/c/*` (ascon-c `getcycles`) and `bench/results/ts/*` (TypeScript and Node built-in crypto). The only hand-typed numbers are the paper's Table 19 values, labelled as such.

## 1. Environment

### C baseline (WSL2)

| Item | Value |
|---|---|
| Timestamp | 2026-11-24 00:32:21 PST (UTC+08:00) |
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
| Timestamp | 2026-11-23T16:32:30.114Z (local time zone Asia/Manila, UTC+8) |
| OS | Windows 11 Home 10.0.26300 (win32 x64) |
| CPU | AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 logical CPUs) |
| Node.js / V8 / OpenSSL | v24.16.0 / 13.6.233.17-node.49 / 3.5.6 |
| Run under | plain `node` on compiled JavaScript (`dist-bench/`, built by `tsc -p tsconfig.bench.json`), no TypeScript loader |
| Pinning | cmd.exe start /affinity 4; requested CPU 2 (mask 0x4); verified mask 0x4 (read back via PowerShell ProcessorAffinity): pinned as requested |
| Git commit | `947665afe8f27c7ddb0d89050b73f1a619e30616` (working tree had uncommitted changes) |
| Samples | 30 per case, each at least 50 ms (batch size calibrated) |
| Warm-up | at least 10000 calls and at least 1000 ms per case (capped at 10000 ms) |
| Timer | process.hrtime.bigint() |
| Statistics | median and quartiles (linear interpolation (type 7)) |
| TSC GHz used for cycles/byte | 1.996197 (from bench/results/c/environment.txt (dmesg: tsc: Detected 1996.197 MHz processor)) |
| Correctness checks before timing | p^12 (Uint32 and BigInt): Milestone 1 self-test; Ascon-128 encrypt + decrypt: KAT Count = 1057; Ascon-128 encrypt + decrypt: KAT Count = 1089; Ascon-128a encrypt + decrypt: KAT Count = 1057; Ascon-128a encrypt + decrypt: KAT Count = 1089; Ascon-AEAD128 encrypt + decrypt: KAT Count = 1057; Ascon-AEAD128 encrypt + decrypt: KAT Count = 1089; Ascon-Hash (v1.2): KAT Count = 1; Ascon-Hash (v1.2): KAT Count = 1025; Ascon-Hash256 (SP 800-232): KAT Count = 1; Ascon-Hash256 (SP 800-232): KAT Count = 1025; Ascon AEAD round trips on the benchmark inputs (10 sizes, 3 variants); aes-128-gcm and chacha20-poly1305 round trips (10 sizes); sha256('abc') known answer |
| Sink (proves results were consumed) | 184 |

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
| Ascon-128 | ref | 328 | 49.4 | 29.4 | 19.5 | 14.6 | 9.9 | 9.8 |
| Ascon-128 | opt64 | 250 | 36.0 | 21.7 | 14.5 | 10.9 | 7.5 | 7.4 |
| Ascon-128a | ref | 359 | 41.7 | 27.1 | 17.3 | 12.3 | 7.6 | 7.5 |
| Ascon-128a | opt64 | 250 | 37.4 | 19.9 | 12.4 | 8.7 | 5.1 | 5.0 |
| Ascon-Hash | ref | 728 | 96.9 | 57.1 | 36.4 | 26.3 | 16.7 | 16.6 |
| Ascon-Hash | opt64 | 525 | 72.3 | 43.3 | 28.8 | 21.6 | 14.7 | 14.6 |

Run-to-run spread (smallest - largest per-run median across the 5 runs):

| Algorithm | Impl | 1 | 8 | 16 | 32 | 64 | 1536 | long (2048) |
|---|---|---|---|---|---|---|---|---|
| Ascon-128 | ref | 325-366 | 48.9-49.5 | 29.2-33.0 | 19.4-19.6 | 14.5-14.6 | 9.8-9.9 | 9.7-9.8 |
| Ascon-128 | opt64 | 247-256 | 36.0-36.0 | 21.7-21.7 | 14.5-14.6 | 10.9-12.2 | 7.5-7.6 | 7.4-7.5 |
| Ascon-128a | ref | 342-376 | 41.7-41.8 | 27.0-32.1 | 17.1-20.8 | 12.2-13.8 | 7.5-8.6 | 7.4-8.5 |
| Ascon-128a | opt64 | 249-255 | 29.6-37.5 | 19.9-20.0 | 12.4-12.5 | 8.7-8.7 | 5.1-5.1 | 5.0-5.0 |
| Ascon-Hash | ref | 705-742 | 96.3-97.1 | 56.7-57.3 | 36.4-36.7 | 26.3-26.5 | 16.6-16.8 | 16.5-16.7 |
| Ascon-Hash | opt64 | 496-542 | 72.2-72.7 | 43.2-43.6 | 28.8-29.0 | 21.6-21.6 | 14.7-14.7 | 14.6-14.7 |

For comparison, the same table using getcycles' per-run **minimum** (median over the 5 runs); ascon-c's own summary row uses the minimum:

| Algorithm | Impl | 1 | 8 | 16 | 32 | 64 | 1536 | long (2048) |
|---|---|---|---|---|---|---|---|---|
| Ascon-128 | ref | 317 | 48.9 | 29.2 | 19.3 | 14.5 | 9.8 | 9.7 |
| Ascon-128 | opt64 | 246 | 35.9 | 21.6 | 14.4 | 10.8 | 7.5 | 7.4 |
| Ascon-128a | ref | 333 | 41.7 | 26.9 | 17.2 | 12.2 | 7.5 | 7.4 |
| Ascon-128a | opt64 | 249 | 29.4 | 19.9 | 12.4 | 8.6 | 5.1 | 5.0 |
| Ascon-Hash | ref | 640 | 96.1 | 56.6 | 36.3 | 26.2 | 16.6 | 16.5 |
| Ascon-Hash | opt64 | 488 | 72.1 | 43.2 | 28.8 | 21.5 | 14.6 | 14.5 |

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
| (i) Ascon-128: 1 B cost / long cost | 32.2 | 33.8 | 33.5 | 22.6 |
| (i) Ascon-128a: 1 B cost / long cost | 46.8 | 50.0 | 47.9 | 34.5 |
| (ii) Ascon-128 long / Ascon-128a long | 1.46 | 1.48 | 1.31 | 1.51 |
| (iii) Ascon-Hash long / Ascon-128 long | ~2 (approx., verify) | 1.97 | 1.69 | 1.91 |

## 5. TypeScript and Node built-in crypto

ns/call = median over the samples, IQR = [Q1, Q3]. cycles/byte = ns/byte x TSC GHz (1.996197 GHz), i.e. **TSC-equivalent** cycles, the same unit as the C table.

### 5a. Permutation p^12 only

| Implementation | median ns/call | IQR ns [Q1, Q3] | TSC cycles/call |
|---|---|---|---|
| p^12 permutation, Uint32Array (optimized) | 8,156 | [8,062, 8,282] | 16280 |
| p^12 permutation, BigInt (naive reference) | 32,324 | [31,857, 32,658] | 64526 |

**Speedup of the Uint32Array version over BigInt: 3.96x** (ratio of medians).

### 5b. Full operations, every function and size

#### Ascon-128 (v1.2) encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 12,285 | [12,126, 12,527] | n/a | n/a | n/a |
| 1 | 12,189 | [12,027, 12,553] | 12189 | 24331 | [24008, 25059] |
| 8 | 15,001 | [14,781, 15,193] | 1875 | 3743 | [3688, 3791] |
| 16 | 17,697 | [17,456, 17,847] | 1106 | 2208 | [2178, 2227] |
| 32 | 23,251 | [22,987, 23,918] | 727 | 1450 | [1434, 1492] |
| 64 | 35,621 | [35,276, 36,160] | 557 | 1111 | [1100, 1128] |
| 256 | 112,918 | [111,475, 114,105] | 441 | 880 | [869, 890] |
| 1024 | 509,439 | [503,276, 532,835] | 497 | 993 | [981, 1039] |
| 1536 | 792,315 | [785,860, 805,994] | 516 | 1030 | [1021, 1047] |
| 16384 | 8,818,050 | [8,717,581, 8,890,084] | 538 | 1074 | [1062, 1083] |

#### Ascon-128 (v1.2) decrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 11,731 | [11,597, 11,869] | n/a | n/a | n/a |
| 1 | 11,514 | [11,401, 11,663] | 11514 | 22985 | [22758, 23281] |
| 8 | 14,324 | [14,213, 14,690] | 1791 | 3574 | [3547, 3666] |
| 16 | 17,087 | [16,941, 17,410] | 1068 | 2132 | [2114, 2172] |
| 32 | 23,196 | [22,652, 23,708] | 725 | 1447 | [1413, 1479] |
| 64 | 33,765 | [33,306, 34,123] | 528 | 1053 | [1039, 1064] |
| 256 | 112,947 | [111,112, 114,653] | 441 | 881 | [866, 894] |
| 1024 | 513,722 | [506,716, 517,059] | 502 | 1001 | [988, 1008] |
| 1536 | 799,362 | [783,916, 812,211] | 520 | 1039 | [1019, 1056] |
| 16384 | 8,900,825 | [8,869,803, 8,984,231] | 543 | 1084 | [1081, 1095] |

#### Ascon-128a (v1.2) encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 12,415 | [12,283, 12,565] | n/a | n/a | n/a |
| 1 | 12,293 | [12,127, 12,475] | 12293 | 24540 | [24209, 24903] |
| 8 | 12,318 | [12,145, 12,545] | 1540 | 3074 | [3031, 3130] |
| 16 | 16,113 | [15,966, 16,333] | 1007 | 2010 | [1992, 2038] |
| 32 | 19,792 | [19,568, 20,119] | 619 | 1235 | [1221, 1255] |
| 64 | 28,012 | [27,515, 28,453] | 438 | 874 | [858, 887] |
| 256 | 76,152 | [75,311, 77,123] | 297 | 594 | [587, 601] |
| 1024 | 314,246 | [176,458, 322,888] | 307 | 613 | [344, 629] |
| 1536 | 501,259 | [497,302, 511,334] | 326 | 651 | [646, 665] |
| 16384 | 5,834,800 | [5,795,895, 5,883,938] | 356 | 711 | [706, 717] |

#### Ascon-128a (v1.2) decrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 11,923 | [11,841, 12,109] | n/a | n/a | n/a |
| 1 | 11,896 | [11,794, 12,077] | 11896 | 23747 | [23544, 24109] |
| 8 | 11,783 | [11,667, 11,982] | 1473 | 2940 | [2911, 2990] |
| 16 | 15,494 | [15,318, 15,600] | 968 | 1933 | [1911, 1946] |
| 32 | 18,989 | [18,539, 19,264] | 593 | 1185 | [1156, 1202] |
| 64 | 26,015 | [25,614, 26,464] | 406 | 811 | [799, 825] |
| 256 | 75,124 | [74,359, 76,216] | 293 | 586 | [580, 594] |
| 1024 | 323,936 | [318,746, 327,068] | 316 | 631 | [621, 638] |
| 1536 | 505,802 | [501,094, 509,778] | 329 | 657 | [651, 663] |
| 16384 | 5,941,006 | [5,889,925, 5,975,361] | 363 | 724 | [718, 728] |

#### Ascon-AEAD128 (SP 800-232) encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 12,548 | [12,348, 12,803] | n/a | n/a | n/a |
| 1 | 12,570 | [12,481, 12,777] | 12570 | 25092 | [24914, 25505] |
| 8 | 12,538 | [12,440, 12,768] | 1567 | 3128 | [3104, 3186] |
| 16 | 16,306 | [16,116, 16,577] | 1019 | 2034 | [2011, 2068] |
| 32 | 20,041 | [19,771, 20,551] | 626 | 1250 | [1233, 1282] |
| 64 | 28,492 | [27,930, 28,894] | 445 | 889 | [871, 901] |
| 256 | 77,071 | [76,291, 78,303] | 301 | 601 | [595, 611] |
| 1024 | 323,938 | [319,404, 327,508] | 316 | 631 | [623, 638] |
| 1536 | 505,311 | [500,868, 513,314] | 329 | 657 | [651, 667] |
| 16384 | 5,812,544 | [5,791,111, 5,856,194] | 355 | 708 | [706, 714] |

#### Ascon-Hash (v1.2)

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 26,006 | [25,600, 26,611] | n/a | n/a | n/a |
| 1 | 26,365 | [26,030, 26,892] | 26365 | 52631 | [51962, 53682] |
| 8 | 31,618 | [31,341, 31,941] | 3952 | 7889 | [7820, 7970] |
| 16 | 36,262 | [36,051, 36,952] | 2266 | 4524 | [4498, 4610] |
| 32 | 47,577 | [47,092, 48,089] | 1487 | 2968 | [2938, 3000] |
| 64 | 73,069 | [72,170, 73,760] | 1142 | 2279 | [2251, 2301] |
| 256 | 242,864 | [240,583, 246,205] | 949 | 1894 | [1876, 1920] |
| 1024 | 1,062,510 | [1,047,637, 1,082,281] | 1038 | 2071 | [2042, 2110] |
| 1536 | 1,587,563 | [1,575,595, 1,598,642] | 1034 | 2063 | [2048, 2078] |
| 16384 | 16,818,750 | [16,616,769, 17,060,100] | 1027 | 2049 | [2025, 2079] |

#### Ascon-Hash256 (SP 800-232)

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 26,204 | [25,950, 26,823] | n/a | n/a | n/a |
| 1 | 26,256 | [25,939, 26,700] | 26256 | 52413 | [51780, 53298] |
| 8 | 31,601 | [31,146, 31,925] | 3950 | 7885 | [7772, 7966] |
| 16 | 36,765 | [36,536, 37,739] | 2298 | 4587 | [4558, 4708] |
| 32 | 47,458 | [46,889, 48,368] | 1483 | 2961 | [2925, 3017] |
| 64 | 72,701 | [72,184, 73,379] | 1136 | 2268 | [2251, 2289] |
| 256 | 243,696 | [240,480, 248,080] | 952 | 1900 | [1875, 1934] |
| 1024 | 1,059,075 | [1,047,393, 1,070,980] | 1034 | 2065 | [2042, 2088] |
| 1536 | 1,604,881 | [1,585,423, 1,621,722] | 1045 | 2086 | [2060, 2108] |
| 16384 | 16,928,550 | [16,719,138, 17,058,906] | 1033 | 2063 | [2037, 2078] |

#### Node aes-128-gcm encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 6,414 | [6,297, 8,336] | n/a | n/a | n/a |
| 1 | 6,749 | [6,446, 8,712] | 6749 | 13472 | [12867, 17391] |
| 8 | 6,545 | [6,388, 8,458] | 818 | 1633 | [1594, 2110] |
| 16 | 6,334 | [6,112, 8,124] | 396 | 790 | [763, 1014] |
| 32 | 6,297 | [6,177, 6,601] | 197 | 393 | [385, 412] |
| 64 | 6,232 | [6,177, 6,391] | 97.4 | 194 | [193, 199] |
| 256 | 6,321 | [6,254, 6,460] | 24.7 | 49.3 | [48.8, 50.4] |
| 1024 | 6,810 | [6,600, 7,129] | 6.65 | 13.3 | [12.9, 13.9] |
| 1536 | 7,068 | [6,808, 7,829] | 4.60 | 9.19 | [8.85, 10.2] |
| 16384 | 17,768 | [14,210, 18,773] | 1.08 | 2.17 | [1.73, 2.29] |

#### Node chacha20-poly1305 encrypt

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 6,768 | [6,528, 8,480] | n/a | n/a | n/a |
| 1 | 7,177 | [7,002, 9,245] | 7177 | 14328 | [13978, 18455] |
| 8 | 6,997 | [6,915, 8,898] | 875 | 1746 | [1725, 2220] |
| 16 | 6,884 | [6,758, 8,649] | 430 | 859 | [843, 1079] |
| 32 | 6,829 | [6,709, 6,963] | 213 | 426 | [418, 434] |
| 64 | 6,957 | [6,804, 7,267] | 109 | 217 | [212, 227] |
| 256 | 6,999 | [6,956, 7,122] | 27.3 | 54.6 | [54.2, 55.5] |
| 1024 | 7,513 | [7,369, 7,813] | 7.34 | 14.6 | [14.4, 15.2] |
| 1536 | 8,062 | [7,932, 8,294] | 5.25 | 10.5 | [10.3, 10.8] |
| 16384 | 25,242 | [21,653, 26,961] | 1.54 | 3.08 | [2.64, 3.29] |

#### Node sha256

| Size (B) | median ns/call | IQR ns [Q1, Q3] | ns/byte | cycles/byte (TSC) | cycles/byte IQR |
|---|---|---|---|---|---|
| 0 | 3,113 | [2,200, 3,144] | n/a | n/a | n/a |
| 1 | 2,130 | [2,042, 2,289] | 2130 | 4251 | [4076, 4569] |
| 8 | 2,819 | [2,137, 2,936] | 352 | 703 | [533, 733] |
| 16 | 2,824 | [2,017, 2,875] | 176 | 352 | [252, 359] |
| 32 | 2,091 | [1,928, 3,888] | 65.3 | 130 | [120, 243] |
| 64 | 1,978 | [1,939, 3,854] | 30.9 | 61.7 | [60.5, 120] |
| 256 | 2,199 | [2,152, 4,027] | 8.59 | 17.1 | [16.8, 31.4] |
| 1024 | 2,957 | [2,929, 3,096] | 2.89 | 5.76 | [5.71, 6.03] |
| 1536 | 3,520 | [3,464, 3,603] | 2.29 | 4.57 | [4.50, 4.68] |
| 16384 | 18,684 | [18,613, 18,922] | 1.14 | 2.28 | [2.27, 2.31] |

### 5c. TypeScript vs C slowdown (cycles/byte, TS / C)

C has no 16384 B measurement; for that column the C "long" (2048 B) value is used, as the per-byte cost has flattened out by then.

| Function | Size (B) | TS cpb | C opt64 cpb | TS / opt64 | C ref cpb | TS / ref |
|---|---|---|---|---|---|---|
| Ascon-128 encrypt | 64 | 1111 | 10.9 | 102x | 14.6 | 76.1x |
| Ascon-128 encrypt | 1536 | 1030 | 7.5 | 137x | 9.9 | 104x |
| Ascon-128 encrypt | 16384 (C: 2048) | 1074 | 7.4 | 145x | 9.8 | 110x |
| Ascon-128a encrypt | 64 | 874 | 8.7 | 100x | 12.3 | 71.0x |
| Ascon-128a encrypt | 1536 | 651 | 5.1 | 128x | 7.6 | 85.7x |
| Ascon-128a encrypt | 16384 (C: 2048) | 711 | 5.0 | 142x | 7.5 | 94.8x |
| Ascon-Hash | 64 | 2279 | 21.6 | 106x | 26.3 | 86.7x |
| Ascon-Hash | 1536 | 2063 | 14.7 | 140x | 16.7 | 124x |
| Ascon-Hash | 16384 (C: 2048) | 2049 | 14.6 | 140x | 16.6 | 123x |

### 5d. Ascon (TypeScript) vs Node native AES-128-GCM and ChaCha20-Poly1305

Node's ciphers are native OpenSSL code (AES uses AES-NI hardware instructions); each call includes `createCipheriv` setup. Ratios > 1 mean the TypeScript Ascon call is slower.

| Size (B) | Ascon-128 ns | Ascon-AEAD128 ns | AES-128-GCM ns | ChaCha20-Poly1305 ns | AEAD128 / GCM | AEAD128 / ChaCha | Hash256 / SHA-256 |
|---|---|---|---|---|---|---|---|
| 0 | 12,285 | 12,548 | 6,414 | 6,768 | 1.96x | 1.85x | 8.42x |
| 1 | 12,189 | 12,570 | 6,749 | 7,177 | 1.86x | 1.75x | 12.3x |
| 8 | 15,001 | 12,538 | 6,545 | 6,997 | 1.92x | 1.79x | 11.2x |
| 16 | 17,697 | 16,306 | 6,334 | 6,884 | 2.57x | 2.37x | 13.0x |
| 32 | 23,251 | 20,041 | 6,297 | 6,829 | 3.18x | 2.93x | 22.7x |
| 64 | 35,621 | 28,492 | 6,232 | 6,957 | 4.57x | 4.10x | 36.8x |
| 256 | 112,918 | 77,071 | 6,321 | 6,999 | 12.2x | 11.0x | 111x |
| 1024 | 509,439 | 323,938 | 6,810 | 7,513 | 47.6x | 43.1x | 358x |
| 1536 | 792,315 | 505,311 | 7,068 | 8,062 | 71.5x | 62.7x | 456x |
| 16384 | 8,818,050 | 5,812,544 | 17,768 | 25,242 | 327x | 230x | 906x |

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
