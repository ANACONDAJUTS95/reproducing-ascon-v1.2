# T4. TypeScript implementation: permutation tiers and comparison with C

## p^12 permutation, time per call

| Implementation | median ns | IQR ns [Q1, Q3] | speedup vs BigInt | speedup vs readable |
|---|---|---|---|---|
| BigInt (naive) | 12,455 | [12,422, 12,475] | 1.00x | - |
| Uint32Array (readable) | 3,243 | [3,233, 3,247] | 3.84x | 1.00x |
| Uint32Array (tuned) | 124.0 | [124.0, 124.1] | 100x | 26.1x |

## Cycles/byte (TSC) and slowdown vs C opt64

| Function | Size (B) | TS readable | TS tuned | C opt64 | readable / C | tuned / C |
|---|---|---|---|---|---|---|
| Ascon-128a encrypt | 64 | 362 | 65.1 | 3.4 | 106x | 19.2x |
| Ascon-128a encrypt | 1536 | 260 | 18.1 | 2.1 | 124x | 8.64x |
| Ascon-128a encrypt | 16384 (C: 2048) | 287 | 16.2 | 2.0 | 144x | 8.10x |
| Ascon-Hash | 64 | 905 | 73.0 | 8.6 | 105x | 8.49x |
| Ascon-Hash | 1536 | 824 | 36.6 | 5.9 | 140x | 6.20x |
| Ascon-Hash | 16384 (C: 2048) | 819 | 35.1 | 5.8 | 141x | 6.06x |

- Source: bench/results/ts/summary.csv (30 samples per case, median; IQR = interquartile range) and bench/results/c/*_run*.txt; same values as reports/milestone-4.md sections 5a, 5c and 5f.
- TypeScript cycles/byte = ns/byte x TSC GHz (1.996197). For 16384 B the C 'long' (2048 B) value is used.
- readable = src/permutation.ts, tuned = src/permutation.tuned.ts, both in the same (unchanged) mode code.
