# Third-party material

The source code in this repository is original work under the MIT license (see `LICENSE`). The
following third-party material is included or used.

## Official Known-Answer Test files (included)

The KAT files under `test/kat/` are copied byte-for-byte from the Ascon designers' repository
[ascon/ascon-c](https://github.com/ascon/ascon-c):

| Files | ascon-c ref |
|---|---|
| `test/kat/v1.2/ascon128/LWC_AEAD_KAT_128_128.txt`, `test/kat/v1.2/ascon128a/LWC_AEAD_KAT_128_128.txt`, `test/kat/v1.2/asconhash/LWC_HASH_KAT_256.txt` | tag `v1.2.8` (commit `b359dc54e323608008d859d54158570437a40425`) |
| `test/kat/sp800-232/asconaead128/LWC_AEAD_KAT_128_128.txt`, `test/kat/sp800-232/asconhash256/LWC_HASH_KAT_128_256.txt` | commit `446347f21b209f3921c65ece70027c366cbe1693` |

**License:** ascon-c is distributed under **CC0 1.0 Universal** (public domain dedication). This was
checked, not assumed: the repository's only license file, `LICENSE` at the repository root, begins
"CC0 1.0 Universal" at both refs above, and the file is identical at both (115 lines). Upstream
paths and SHA-256 checksums of every KAT file are in `test/kat/v1.2/SOURCE.md` and
`test/kat/sp800-232/SOURCE.md`; `npm run kat:verify` re-checks them.

No ascon-c **code** is included in this repository. ascon-c is only cloned and built outside the
repository (by `scripts/bench-c.sh`, under `~/ascon-bench` in WSL) to run its own `getcycles`
benchmark as an external baseline; only that program's text output is stored, in `bench/results/c/`.

## Development tools (not included; installed by `npm ci`)

Listed in `package.json` as devDependencies, each under its own license: TypeScript, Vitest, tsx,
@types/node, and, for rendering the paper figures (`npm run figures`): vega and vega-lite
(BSD-3-Clause), @resvg/resvg-js (MPL-2.0), opentype.js (MIT), and the DejaVu fonts
(`dejavu-fonts-ttf`; Bitstream Vera / DejaVu font license). The figure PNGs in `paper/figures/`
contain text rendered with DejaVu Sans; the SVGs name the font but do not embed it.
