# T3. Paper vs measured: ratios of cycles/byte

| Ratio | Paper (Table 19) | C opt64 | C ref | TypeScript (readable) | TypeScript (tuned) |
|---|---|---|---|---|---|
| (i) Ascon-128: 1 B cost / long cost | 32.2 | 32.6 | 33.8 | 23.5 | 96.2 |
| (i) Ascon-128a: 1 B cost / long cost | 46.8 | 49.2 | 43.9 | 36.3 | 135 |
| (ii) Ascon-128 long / Ascon-128a long | 1.46 | 1.50 | 1.30 | 1.51 | 1.36 |
| (iii) Ascon-Hash long / Ascon-128 long | ~2 (approx., verify) | 1.93 | 1.69 | 1.89 | 1.60 |

- Source: bench/results/c/*_run*.txt and bench/results/ts/summary.csv; identical to reports/milestone-4.md section 4.
- 'long' = paper's long messages; C: 2048 B; TypeScript: 16384 B. Ratios do not depend on the TSC frequency.
- The paper's Ascon-Hash ratio (~2) is approximate and must be verified against the paper.
