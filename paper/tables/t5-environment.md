# T5. Experimental environment

| Item | Value |
|---|---|
| CPU | AMD Ryzen AI 9 HX 370 w/ Radeon 890M, 24 logical CPUs (hybrid Zen 5 + Zen 5c) |
| Core-type probe | Windows fast group: logical CPUs 0, 1, 2, 3, 4, 5, 6, 7; slow: 8-23; WSL: all CPUs 5.00-5.09 GHz |
| Benchmark CPU | logical CPU 2; core 5.002 GHz (probe); TSC 1996.205 MHz (dmesg: tsc: Detected 1996.205 MHz processor) |
| OS (TypeScript side) | Windows 11 Home 10.0.26300 (win32 x64) |
| OS (C side) | WSL2 Ubuntu, Linux kernel 6.6.87.2-microsoft-standard-WSL2 |
| Node.js / V8 / OpenSSL | v24.16.0 / 13.6.233.17-node.49 / 3.5.6 |
| C compiler / CMake | gcc (Ubuntu 13.3.0-6ubuntu2~24.04.1) 13.3.0 / cmake version 3.28.3 |
| C flags (ascon-c Release) | -O3 -DNDEBUG -std=c99 -O2 -fomit-frame-pointer -march=native -mtune=native |
| ascon-c baseline | tag v1.2.8, commit b359dc54e323608008d859d54158570437a40425; implementations ref and opt64; getcycles, 5 runs |
| Pinning (TypeScript) | cmd.exe start /affinity 4, verified mask 0x4 |
| Pinning (C) | taskset -c 2 |
| TypeScript method | compiled JS under plain node; 30 samples >= 50 ms; warm-up at least 10000 calls and at least 1000 ms per case (capped at 10000 ms) |
| Power settings | plugged in; G-Helper Turbo; iGPU only; Windows Energy Saver off; Windows power mode Best performance (as stated by the operator, not measured) |
| KAT sources | v1.2: https://github.com/ascon/ascon-c, tag v1.2.8 (Ascon v1.2); SP 800-232: https://github.com/ascon/ascon-c, commit 446347f21b209f3921c65ece70027c366cbe1693 (NIST SP 800-232) |
| Benchmarked commit | TypeScript: 5f0402bab119b253b27a5b5a9ce0357a3971a636 (dirty: false); C run recorded commit 5f0402bab119b253b27a5b5a9ce0357a3971a636 |

- Sources: bench/results/ts/environment.json, bench/results/c/environment.txt, bench/results/probe/summary.json, bench/config.json, test/kat/*/SOURCE.md.
- Power settings are as stated by the operator, not measured.
- p{...} column needs no extra LaTeX package (it is part of the standard array support of the tabular environment).
