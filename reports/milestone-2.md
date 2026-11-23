# Milestone 2 report: Ascon-128 / Ascon-128a AEAD and Ascon-Hash (v1.2)

Generated: 2026-11-23 22:45:44 UTC+08:00 (Asia/Manila)

## Environment

| Item | Value |
|---|---|
| OS | Windows 11 Home 10.0.26300 (win32 x64) |
| CPU | AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 logical cores) |
| Node.js | v24.16.0 |
| npm | 11.13.0 |
| Git commit | 208271b47f64450c1c8138c1663267fe0052f314 (uncommitted changes) |

## Official KAT results

Each record is one test: AEAD records check both encrypt (== CT) and decrypt (== PT); hash records check MD.

| Variant | Records | Passed | Failed |
|---|---|---|---|
| Ascon-128 | 1089 | 1089 | 0 |
| Ascon-128a | 1089 | 1089 | 0 |
| Ascon-Hash | 1025 | 1025 | 0 |

## Property tests

| Check | Result |
|---|---|
| Tamper (1 flipped bit in ciphertext / tag / AD / nonce -> null) | PASS (830/830) |
| Wrong key (-> null) | PASS (336/336) |
| Round-trip (500 seeded random cases per variant) | PASS (1000/1000) |
| Boundary lengths (0, rate-1, rate, rate+1, 2*rate for PT and AD) | PASS (50/50) |
| Permutation-call counting | PASS (27/27) |
| Input validation / input handling | PASS (13/13) |
| KAT parser (LF + CRLF, record counts) | PASS (3/3) |
| Variants (IV encodes parameters) | PASS (2/2) |
| Hash extras (initial state = Milestone 1 self-test, output length) | PASS (3/3) |

## Whole test suite

```
Tests: 5495 passed, 0 failed, 5495 total (4 test files, including Milestone 1)
```

## Measured permutation calls (encryption, empty AD)

Claim tested: with empty AD, a message shorter than the rate needs exactly two p^12 calls (initialization + finalization) and no p^b calls. Longer messages add one p^b per full plaintext block.

| Variant | Message | p^12 calls | p^b calls | Expected (p^12 / p^b) | Match |
|---|---|---|---|---|---|
| Ascon-128 (p^b = p^6) | empty message | 2 | 0 | 2 / 0 | yes |
| Ascon-128 (p^b = p^6) | 1 byte | 2 | 0 | 2 / 0 | yes |
| Ascon-128 (p^b = p^6) | rate-1 (7 bytes) | 2 | 0 | 2 / 0 | yes |
| Ascon-128 (p^b = p^6) | rate (8 bytes) | 2 | 1 | 2 / 1 | yes |
| Ascon-128 (p^b = p^6) | rate+1 (9 bytes) | 2 | 1 | 2 / 1 | yes |
| Ascon-128 (p^b = p^6) | 64 bytes | 2 | 8 | 2 / 8 | yes |
| Ascon-128a (p^b = p^8) | empty message | 2 | 0 | 2 / 0 | yes |
| Ascon-128a (p^b = p^8) | 1 byte | 2 | 0 | 2 / 0 | yes |
| Ascon-128a (p^b = p^8) | rate-1 (15 bytes) | 2 | 0 | 2 / 0 | yes |
| Ascon-128a (p^b = p^8) | rate (16 bytes) | 2 | 1 | 2 / 1 | yes |
| Ascon-128a (p^b = p^8) | rate+1 (17 bytes) | 2 | 1 | 2 / 1 | yes |
| Ascon-128a (p^b = p^8) | 64 bytes | 2 | 4 | 2 / 4 | yes |

## Verdict

**MILESTONE 2: ALL CHECKS PASSED**

Every official KAT record for Ascon-128, Ascon-128a and Ascon-Hash (v1.2) matches, all tamper / wrong-key / round-trip / boundary / validation tests pass, the permutation-call counts match the specification, and Milestone 1 still passes.
