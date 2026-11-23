# Ascon v1.2 KAT verification report

Generated: 2026-11-23 22:45:39 UTC+08:00 (Asia/Manila)

KAT source: https://github.com/ascon/ascon-c, tag `v1.2.8`

## Environment

| Item | Value |
|---|---|
| OS | Windows 11 Home 10.0.26300 (win32 x64) |
| CPU | AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 logical cores) |
| Node.js | v24.16.0 |
| npm | 11.13.0 |
| Git commit | 208271b47f64450c1c8138c1663267fe0052f314 (working tree has uncommitted changes) |

## Results

| File | Existed before run | Downloaded | Cases (expected / actual) | SHA-256 match | First-record check | Line endings |
|---|---|---|---|---|---|---|
| test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt | yes | no | 1089 / 1089 | yes | pass | LF |
| test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt | yes | no | 1089 / 1089 | yes | pass | LF |
| test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt | yes | no | 1025 / 1025 | yes | pass | LF |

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

## Verdict

**ALL KAT FILES VERIFIED**

All three files are byte-for-byte identical to the upstream files (checksums match), contain the expected number of test cases, start with the expected first record, and use LF line endings. Milestone 1 tests still pass.

## Milestone 1 test suite (`npm test`)

```
Test Files  4 passed (4)
Tests  5495 passed (5495)
```

Result: PASSED
