# KAT provenance

Source: https://github.com/ascon/ascon-c, tag v1.2.8 (Ascon v1.2)
Downloaded: 2026-11-23
Download URL pattern: https://raw.githubusercontent.com/ascon/ascon-c/v1.2.8/<upstream path>

| Local path | Upstream path | Cases | SHA-256 |
|---|---|---|---|
| test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt | crypto_aead/ascon128v12/LWC_AEAD_KAT_128_128.txt | 1089 | 6d616b2ab817f391030ab3ba15dff37fad20433f7a7ac925aadcba550b12e3b0 |
| test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt | crypto_aead/ascon128av12/LWC_AEAD_KAT_128_128.txt | 1089 | d453a54fd663316a6223734013dcd2d732e2b1dee0c85391cf6f818000322fd9 |
| test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt | crypto_hash/asconhashv12/LWC_HASH_KAT_256.txt | 1025 | d2bcd84caf152a643eb6e7615bd39b7f18a3d2465d5936d1b76aef7a173975ca |

The files are stored byte-for-byte as published upstream (LF line endings).
`.gitattributes` contains `test/kat/** -text` so Git never converts them.

How to verify: Run npm run kat:verify
