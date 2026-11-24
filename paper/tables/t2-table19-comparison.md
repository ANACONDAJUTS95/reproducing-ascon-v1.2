# T2. Paper Table 19 vs measured C (cycles/byte)

| Algorithm | Source | 1 | 8 | 16 | 32 | 64 | 1536 | long |
|---|---|---|---|---|---|---|---|---|
| Ascon-128 | Paper Table 19, i5-6300U (from the paper) | 367 | 58 | 35 | 23 | 17.6 | 11.9 | 11.4 |
| Ascon-128 | C opt64, TSC cycles/byte | 97.7 | 14.3 | 8.6 | 5.8 | 4.4 | 3.0 | 3.0 |
| Ascon-128 | C opt64, est. core cycles/byte | 245 | 35.8 | 21.5 | 14.5 | 11.0 | 7.52 | 7.52 |
| Ascon-128 | C ref, TSC cycles/byte | 132 | 20.1 | 12.0 | 7.9 | 5.9 | 4.0 | 3.9 |
| Ascon-128 | C ref, est. core cycles/byte | 331 | 50.4 | 30.1 | 19.8 | 14.8 | 10.0 | 9.77 |
| Ascon-128a | Paper Table 19, i5-6300U (from the paper) | 365 | 47 | 31 | 19 | 13.5 | 8.0 | 7.8 |
| Ascon-128a | C opt64, TSC cycles/byte | 98.4 | 14.9 | 7.9 | 4.9 | 3.4 | 2.1 | 2.0 |
| Ascon-128a | C opt64, est. core cycles/byte | 247 | 37.3 | 19.8 | 12.3 | 8.52 | 5.26 | 5.01 |
| Ascon-128a | C ref, TSC cycles/byte | 132 | 16.6 | 10.7 | 6.8 | 4.9 | 3.0 | 3.0 |
| Ascon-128a | C ref, est. core cycles/byte | 330 | 41.6 | 26.8 | 17.0 | 12.3 | 7.52 | 7.52 |
| Ascon-Hash | C opt64, TSC cycles/byte | 193 | 28.6 | 17.2 | 11.5 | 8.6 | 5.9 | 5.8 |
| Ascon-Hash | C opt64, est. core cycles/byte | 484 | 71.7 | 43.1 | 28.8 | 21.5 | 14.8 | 14.5 |
| Ascon-Hash | C ref, TSC cycles/byte | 254 | 38.3 | 22.5 | 14.5 | 10.5 | 6.7 | 6.6 |
| Ascon-Hash | C ref, est. core cycles/byte | 637 | 96.0 | 56.4 | 36.3 | 26.3 | 16.8 | 16.5 |

- Source: bench/results/c/*_run*.txt (ascon-c v1.2.8 getcycles), median over 5 runs of getcycles' per-run median; same values as reports/milestone-4.md sections 2 and 5h.
- Measured 'long' = 2048 bytes (getcycles' largest length). Paper values are hand-typed from the paper's Table 19 (to be verified against the J. Cryptology PDF).
- TSC cycles: rdtsc reference cycles at 1996.205 MHz. est. core = TSC x core GHz / TSC GHz = TSC x 5.002 / 1.996205 = TSC x 2.51 (core GHz from the core probe, bench/config.json); an estimate.
- getcycles prints cycles/byte with one decimal; see t2b-c-precision for the effect of that rounding.
