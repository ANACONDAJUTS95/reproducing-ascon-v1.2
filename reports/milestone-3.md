# Milestone 3 report: NIST SP 800-232 (Ascon-AEAD128, Ascon-Hash256) alongside Ascon v1.2

Generated: 2026-11-23 23:51:11 UTC+08:00 (Asia/Manila)

## Environment

| Item | Value |
|---|---|
| OS | Windows 11 Home 10.0.26300 (win32 x64) |
| CPU | AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 logical cores) |
| Node.js | v24.16.0 |
| npm | 11.13.0 |
| Git commit | 7cdb61873bb27ce454550f97dcb760277e710006 (uncommitted changes) |

## Official KAT results (all five sets)

Each record is one test. AEAD records check encrypt (== CT) and decrypt (== PT); hash records check MD.

| Variant | Specification | Records | Passed | Failed |
|---|---|---|---|---|
| Ascon-128 | Ascon v1.2 | 1089 | 1089 | 0 |
| Ascon-128a | Ascon v1.2 | 1089 | 1089 | 0 |
| Ascon-Hash | Ascon v1.2 | 1025 | 1025 | 0 |
| Ascon-AEAD128 | NIST SP 800-232 | 1089 | 1089 | 0 |
| Ascon-Hash256 | NIST SP 800-232 | 1025 | 1025 | 0 |
| **Total** | | **5317** | **5317** | **0** |

## Property tests (Ascon-AEAD128 / Ascon-Hash256 / cross-version)

| Check | Result |
|---|---|
| Tamper (1 flipped bit in ciphertext / tag / AD / nonce -> null) | PASS (415/415) |
| Wrong key (-> null) | PASS (168/168) |
| Round-trip (500 seeded random cases) | PASS (500/500) |
| Boundary lengths (0, 15, 16, 17, 32 for PT and AD; checked against KAT) | PASS (25/25) |
| Permutation-call counting, Ascon-AEAD128 | PASS (17/17) |
| Permutation-call counting, Ascon-Hash256 | PASS (1/1) |
| Hash256 initial-state self-test + extras | PASS (4/4) |
| Version helpers (byte order, padding, domain separation) | PASS (4/4) |
| Variant IVs encode their parameters | PASS (3/3) |
| Input validation (only the 3 supported AEAD variants accepted) | PASS (4/4) |
| KAT parser (SP 800-232 files complete, numbered 1..N) | PASS (1/1) |
| KAT data pattern (Key 00.., Nonce 10.., PT 20.., AD 30..) | PASS (1/1) |
| Cross-version (a) differ, (b) no cross-decrypt, (c) hashes differ, (d) one permutation | PASS (105/105) |

## Test files

| File | Purpose | Result |
|---|---|---|
| permutation.test.ts | Milestone 1: permutation (unchanged) | PASS (28/28) |
| kat.test.ts | Milestone 2: v1.2 KATs (unchanged) | PASS (3206/3206) |
| aead.test.ts | Milestone 2: v1.2 AEAD properties (unchanged) | PASS (2257/2257) |
| hash.test.ts | Milestone 2: v1.2 hash (unchanged) | PASS (4/4) |
| sp800-232.test.ts | Milestone 3: SP 800-232 KATs and properties | PASS (3257/3257) |
| cross-version.test.ts | Milestone 3: cross-version | PASS (105/105) |

```
Whole suite: 8857 passed, 0 failed, 8857 total (6 test files)
```

## Measured permutation calls: Ascon-AEAD128 (encryption, empty AD)

Claim tested: with empty AD, a message shorter than the rate (16 bytes) needs exactly two p^12 calls and no p^8 calls. Longer messages add one p^8 per full plaintext block.

| Message | p^12 calls | p^8 calls | Expected (p^12 / p^8) | Match |
|---|---|---|---|---|
| empty message | 2 | 0 | 2 / 0 | yes |
| 1 byte | 2 | 0 | 2 / 0 | yes |
| rate-1 (15 bytes) | 2 | 0 | 2 / 0 | yes |
| rate (16 bytes) | 2 | 1 | 2 / 1 | yes |
| rate+1 (17 bytes) | 2 | 1 | 2 / 1 | yes |
| 64 bytes | 2 | 4 | 2 / 4 | yes |

## Same input, different versions

Fixed input (SP 800-232 KAT Count = 533): Key = `000102030405060708090A0B0C0D0E0F`, Nonce = `101112131415161718191A1B1C1D1E1F`, AD = `30313233` (4 bytes), PT = `202122232425262728292A2B2C2D2E2F` (16 bytes).

| Variant | Specification | First 16 bytes of ciphertext+tag | Tag (last 16 bytes) |
|---|---|---|---|
| Ascon-128a | Ascon v1.2 | `5009E58542876598D361B0C3C51C81C6` | `7117683651AB3AB8D9A524CAF5F3B537` |
| Ascon-AEAD128 | NIST SP 800-232 | `CF5337FCB70EC45D179E0C3F51BB25AC` | `B2EA6460CFAF4023E574D0D2D9DE2C59` |

Same key, nonce, AD and plaintext, same rate and round numbers, completely different output. The SP 800-232 row matches the official KAT CT for Count = 533.

| Hash of the empty message | Specification | Digest (32 bytes) |
|---|---|---|
| Ascon-Hash | Ascon v1.2 | `7346BC14F036E87AE03D0997913088F5F68411434B3CF8B54FA796A80D251F91` |
| Ascon-Hash256 | NIST SP 800-232 | `0B3BE5850F2F6B98CAF29F8FDEA89B64A1FA70AA249B8F839BD53BAA304D92B2` |

## Verdict

**MILESTONE 3: ALL CHECKS PASSED**

All five official KAT sets pass (Ascon v1.2: Ascon-128, Ascon-128a, Ascon-Hash; NIST SP 800-232: Ascon-AEAD128, Ascon-Hash256). The SP 800-232 variant passes the same tamper / wrong-key / round-trip / boundary / call-count checks as v1.2, the two versions are cleanly separated, and all Milestone 1 and 2 tests still pass unchanged.
