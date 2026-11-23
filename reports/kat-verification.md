# Ascon KAT verification report

Generated: 2026-11-23 23:28:10 UTC+08:00 (Asia/Manila)

KAT sources (https://github.com/ascon/ascon-c):

- Ascon v1.2: tag `v1.2.8`
- NIST SP 800-232: commit `446347f21b209f3921c65ece70027c366cbe1693`

## Environment

| Item | Value |
|---|---|
| OS | Windows 11 Home 10.0.26300 (win32 x64) |
| CPU | AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 logical cores) |
| Node.js | v24.16.0 |
| npm | 11.13.0 |
| Git commit | e5371ac1d32690498dc96e04f544d24804d5caea (working tree has uncommitted changes) |

## Results

| File | Source | Existed before run | Downloaded | Cases (expected / actual) | SHA-256 match | First-record check | Line endings |
|---|---|---|---|---|---|---|---|
| test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt | Ascon v1.2 | yes | no | 1089 / 1089 | yes | pass | LF |
| test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt | Ascon v1.2 | yes | no | 1089 / 1089 | yes | pass | LF |
| test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt | Ascon v1.2 | yes | no | 1025 / 1025 | yes | pass | LF |
| test/kat/sp800-232/asconaead128/LWC_AEAD_KAT_128_128.txt | NIST SP 800-232 | yes | no | 1089 / 1089 | yes | pass | LF |
| test/kat/sp800-232/asconhash256/LWC_HASH_KAT_128_256.txt | NIST SP 800-232 | yes | no | 1025 / 1025 | yes | pass | LF |

`.gitattributes` rule `test/kat/** -text` present: yes

### SHA-256 details

- `test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt`
  - expected: `6d616b2ab817f391030ab3ba15dff37fad20433f7a7ac925aadcba550b12e3b0`
  - actual:   `6d616b2ab817f391030ab3ba15dff37fad20433f7a7ac925aadcba550b12e3b0`
- `test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt`
  - expected: `d453a54fd663316a6223734013dcd2d732e2b1dee0c85391cf6f818000322fd9`
  - actual:   `d453a54fd663316a6223734013dcd2d732e2b1dee0c85391cf6f818000322fd9`
- `test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt`
  - expected: `d2bcd84caf152a643eb6e7615bd39b7f18a3d2465d5936d1b76aef7a173975ca`
  - actual:   `d2bcd84caf152a643eb6e7615bd39b7f18a3d2465d5936d1b76aef7a173975ca`
- `test/kat/sp800-232/asconaead128/LWC_AEAD_KAT_128_128.txt`
  - expected: `bbbc34692fe05e5fda0a3b025585622ab3e3747495e5e3655b29aae8c2a4bd33`
  - actual:   `bbbc34692fe05e5fda0a3b025585622ab3e3747495e5e3655b29aae8c2a4bd33`
- `test/kat/sp800-232/asconhash256/LWC_HASH_KAT_128_256.txt`
  - expected: `b7d6fbc51362f0d62bc7e57b21f3e83242983434a7c92320a4956d915749df17`
  - actual:   `b7d6fbc51362f0d62bc7e57b21f3e83242983434a7c92320a4956d915749df17`

## First record of each file

### ascon128 (expected first CT: `E355159F292911F794CB1432A0103A8A`)

```
Count = 1
Key = 000102030405060708090A0B0C0D0E0F
Nonce = 000102030405060708090A0B0C0D0E0F
PT = 
AD = 
CT = E355159F292911F794CB1432A0103A8A
```

### ascon128a (expected first CT: `7A834E6F09210957067B10FD831F0078`)

```
Count = 1
Key = 000102030405060708090A0B0C0D0E0F
Nonce = 000102030405060708090A0B0C0D0E0F
PT = 
AD = 
CT = 7A834E6F09210957067B10FD831F0078
```

### asconhash (expected first MD: `7346BC14F036E87AE03D0997913088F5F68411434B3CF8B54FA796A80D251F91`)

```
Count = 1
Msg = 
MD = 7346BC14F036E87AE03D0997913088F5F68411434B3CF8B54FA796A80D251F91
```

### asconaead128 (expected first CT: `4F9C278211BEC9316BF68F46EE8B2EC6`)

```
Count = 1
Key = 000102030405060708090A0B0C0D0E0F
Nonce = 101112131415161718191A1B1C1D1E1F
PT = 
AD = 
CT = 4F9C278211BEC9316BF68F46EE8B2EC6
```

### asconhash256 (expected first MD: `0B3BE5850F2F6B98CAF29F8FDEA89B64A1FA70AA249B8F839BD53BAA304D92B2`)

```
Count = 1
Msg = 
MD = 0B3BE5850F2F6B98CAF29F8FDEA89B64A1FA70AA249B8F839BD53BAA304D92B2
```

## Verdict

**ALL KAT FILES VERIFIED**

All 5 files are byte-for-byte identical to the upstream files (checksums match), contain the expected number of test cases, start with the expected first record, and use LF line endings. The test suite passes.

## Test suite (`npm test`)

```
Test Files  6 passed (6)
Tests  8857 passed (8857)
```

Result: PASSED
