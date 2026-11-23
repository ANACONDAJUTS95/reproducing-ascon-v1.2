# KAT provenance

Source: https://github.com/ascon/ascon-c, commit 446347f21b209f3921c65ece70027c366cbe1693 (NIST SP 800-232)
Downloaded: 2026-11-23
Download URL pattern: https://raw.githubusercontent.com/ascon/ascon-c/446347f21b209f3921c65ece70027c366cbe1693/<upstream path>

Pinned to an exact commit because the v1.3.0 tag does not contain these files. A commit hash can never move, so the download is reproducible.

| Local path | Upstream path | Cases | SHA-256 |
|---|---|---|---|
| test/kat/sp800-232/asconaead128/LWC_AEAD_KAT_128_128.txt | crypto_aead/asconaead128/LWC_AEAD_KAT_128_128.txt | 1089 | bbbc34692fe05e5fda0a3b025585622ab3e3747495e5e3655b29aae8c2a4bd33 |
| test/kat/sp800-232/asconhash256/LWC_HASH_KAT_128_256.txt | crypto_hash/asconhash256/LWC_HASH_KAT_128_256.txt | 1025 | b7d6fbc51362f0d62bc7e57b21f3e83242983434a7c92320a4956d915749df17 |

The files are stored byte-for-byte as published upstream (LF line endings).
`.gitattributes` contains `test/kat/** -text` so Git never converts them.

How to verify: Run npm run kat:verify
