# T2b (supplementary). Rounding of getcycles' printed cycles/byte at 2048 bytes

## Long-message cost (TSC cycles/byte)

| Algorithm | Impl | printed (1 decimal) | from cycles per message |
|---|---|---|---|
| Ascon-128 | opt64 | 3.0 | 2.930 |
| Ascon-128 | ref | 3.9 | 3.877 |
| Ascon-128a | opt64 | 2.0 | 1.968 |
| Ascon-128a | ref | 3.0 | 2.920 |
| Ascon-Hash | opt64 | 5.8 | 5.771 |
| Ascon-Hash | ref | 6.6 | 6.553 |

## Effect on the opt64 ratios

| Ratio | from printed values | from cycles per message |
|---|---|---|
| Ascon-128 long / Ascon-128a long (paper 1.46) | 1.50 | 1.49 |
| Ascon-Hash long / Ascon-128 long (paper ~2) | 1.93 | 1.97 |

- Source: bench/results/c/*_run*.txt. 'printed' = median over runs of the per-run median cycles/byte that getcycles prints with one decimal (the method of reports/milestone-4.md).
- 'from cycles per message' = median over runs of the median of getcycles' 16 integer cycles-per-message counts ('sorted cycles' block), divided by 2048. Same data, no rounding.
