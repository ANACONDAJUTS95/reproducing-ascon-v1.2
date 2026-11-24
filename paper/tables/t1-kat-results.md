# T1. Official KAT results

| Variant | Specification | KAT file (test/kat/...) | Records | Passed | Failed | SHA-256 match | Line endings |
|---|---|---|---|---|---|---|---|
| Ascon-128 | Ascon v1.2 | v1.2/ascon128/LWC_AEAD_KAT_128_128.txt | 1089 | 1089 | 0 | yes | LF |
| Ascon-128a | Ascon v1.2 | v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt | 1089 | 1089 | 0 | yes | LF |
| Ascon-Hash | Ascon v1.2 | v1.2/asconhash/LWC_HASH_KAT_256.txt | 1025 | 1025 | 0 | yes | LF |
| Ascon-AEAD128 | NIST SP 800-232 | sp800-232/asconaead128/LWC_AEAD_KAT_128_128.txt | 1089 | 1089 | 0 | yes | LF |
| Ascon-Hash256 | NIST SP 800-232 | sp800-232/asconhash256/LWC_HASH_KAT_128_256.txt | 1025 | 1025 | 0 | yes | LF |

- Sources: reports/milestone-3.md (Official KAT results) and reports/kat-verification.md (Results).
- KAT sources: v1.2 files: https://github.com/ascon/ascon-c, tag v1.2.8 (Ascon v1.2); SP 800-232 files: https://github.com/ascon/ascon-c, commit 446347f21b209f3921c65ece70027c366cbe1693 (NIST SP 800-232).
- Each record is one test: AEAD records check encrypt (== CT) and decrypt (== PT); hash records check MD.
