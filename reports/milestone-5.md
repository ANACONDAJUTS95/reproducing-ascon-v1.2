# Milestone 5 report: paper figures and tables, README, license, fresh-clone test

No algorithm code was changed, and no benchmark was re-run. Everything below was generated from the
committed result files (`bench/results/**`, `bench/config.json`) and the committed reports, at commit
`e514509` (Milestone 4b final benchmark run).

## 1. Figures and tables

`npm run figures` (`scripts/figures.ts`, shared readers in `scripts/lib/results.ts`) writes all of
them. Rendering is offline and deterministic: vega-lite → vega → SVG in Node (no browser), then
SVG → 600 dpi PNG with @resvg/resvg-js, using the bundled DejaVu Sans font (system fonts disabled) and
real glyph widths for layout. Two runs give byte-identical files, and so does a fresh clone (section 4).

### Figures (`paper/figures/`, captions in `paper/figures/README.md`)

| Figure | Files | Data source |
|---|---|---|
| F1 | `ratios.svg/.png` | `bench/results/c/*_run*.txt`, `bench/results/ts/summary.csv`; paper Table 19 values (hand-typed, labelled) |
| F2 | `c-cpb-vs-size.svg/.png` | `bench/results/c/*_run*.txt`, `bench/results/c/environment.txt` (TSC), `bench/config.json` (core GHz); paper Table 19 |
| F3 | `permutation-tiers.svg/.png` | `bench/results/ts/summary.csv` (p12-bigint, p12-uint32, p12-tuned) |
| F4 | `ns-per-byte.svg/.png` | `bench/results/ts/summary.csv`, `bench/results/c/*_run*.txt` (TSC cycles / recorded TSC GHz) |
| F5 | `mode-share.svg/.png` | `bench/results/ts/summary.csv` (ascon128a-v12-encrypt-tuned, ascon128a-v12-encrypt-noperm) |

Style checks enforced by the script: total width at most 3.5 in (the script refuses wider output;
all five are exactly 3.50 in), 1 SVG unit = 1 pt so all text is 8 pt or more at column width, PNGs at
600 dpi with a `pHYs` chunk, no titles inside the images, legends, and series told apart by marker
shape and dash pattern (gray fills only as a second cue). The script also fails on any vega/vega-lite
warning. Visual review of the first renders found, and the final versions fix: overlapping axis labels,
a legend silently dropped by a vega-lite legend merge conflict, a legend wider than the figure, axis
titles longer than the plot, multi-line annotations drawn into the bars, and low-contrast labels.

### Tables (`paper/tables/`, each as `.md` and plain LaTeX `tabular` `.tex`)

| Table | File | Data source |
|---|---|---|
| T1 KAT results | `t1-kat-results` | `reports/milestone-3.md`, `reports/kat-verification.md`, `test/kat/*/SOURCE.md` |
| T2 Table 19 comparison | `t2-table19-comparison` | `bench/results/c/*_run*.txt`, `bench/config.json`; paper Table 19 (hand-typed) |
| T2b getcycles rounding (supplementary) | `t2b-c-precision` | `bench/results/c/*_run*.txt` (printed cycles/byte vs integer cycles per message) |
| T3 ratios | `t3-ratios` | same as `reports/milestone-4.md` section 4 |
| T4 TypeScript summary | `t4-ts-summary` | `bench/results/ts/summary.csv`, `bench/results/c/*_run*.txt` |
| T5 environment | `t5-environment` | `bench/results/ts/environment.json`, `bench/results/c/environment.txt`, `bench/results/probe/summary.json`, `bench/config.json`, `test/kat/*/SOURCE.md` |

T2b is an addition beyond the requested tables. getcycles prints cycles/byte with one decimal, which
is coarse for long messages (about 2-6 cycles/byte); T2b recomputes the long-message values and the two
opt64 ratios from getcycles' integer cycles-per-message counts in the same result files, so the
effect of that rounding is visible.

### Verification (`test/figures-data.test.ts`, 21 tests)

- Every number in T2, T3 and T4 is recomputed **independently** in the test (its own parsing of the
  getcycles files and `summary.csv`, its own median; it does not import the figures code) and must
  equal the printed value to within half a unit of its last printed digit.
- T3 must equal the committed `reports/milestone-4.md` section 4 cell by cell.
- Every key number in the README must appear both in the README and in the report the README cites,
  and the five KAT SHA-256 values in the README must equal the `SOURCE.md` files.
- Checked that the test catches errors: changing one T3 cell from `1.50` to `1.51` made 2 tests fail;
  regenerating the table made them pass again.

## 2. README, license, citation

- `README.md` rewritten for a reviewer: summary, what is reproduced (with DOI), independence
  statement, results summary (each number copied from and cited to a report, and checked by the test
  above), quick start, benchmarks (requirements, power settings, `bench:probe`, `bench:final`,
  `perf:diagnose`, `figures`), layout, KAT provenance, limitations, no security claims.
- `LICENSE`: MIT, copyright 2026 Anthon Chris Ellys Sierra Sepacio. `package.json`: `"license": "MIT"`
  and `"repository"` set from `git remote get-url origin`.
- `THIRD_PARTY.md`: the KAT files come from ascon-c, whose license was checked at both refs used
  (tag `v1.2.8`, commit `446347f2...`): the root `LICENSE` file is "CC0 1.0 Universal" and identical at
  both. Also lists the figure-rendering devDependencies and the DejaVu font.
- `CITATION.cff` for this repository, with the original paper under `references`.

## 3. Repository hygiene (Step 4)

| Check | Result |
|---|---|
| Hard-coded personal paths in scripts and config (`scripts/`, `package.json`, `tsconfig*.json`, `.gitattributes`, `.gitignore`, `bench/config.json`) | **None.** Scripts use paths relative to the repo root (Node scripts find the root via `package.json`; `bench-c.sh` uses its own location and `$HOME`). |
| Personal paths in recorded results/reports (listed, not edited) | `bench/results/c/environment.txt` lines 11-12 (`ASCON_C_CLONE`, `BUILD_DIR` under `/home/acese/ascon-bench`) and lines 21-47 (recorded compiler command lines with `-I/home/acese/...`). No other tracked file. |
| `node_modules`, build output (`dist/`, `dist-bench/`, `bench/results-quick/`, `coverage/`), `.env`, secrets tracked | **None** (101 tracked files at `e514509`; no secret-like strings found). |
| Tracked files larger than 5 MB | **None.** Largest: the two hash KAT files, 1,141,768 bytes each. |
| `package-lock.json` | Present and tracked; `npm ci` works (both fresh clones). Updated for the new devDependencies. |
| Line endings | This machine has `core.autocrlf=true` (not global config; not changed). `.gitattributes` keeps `test/kat/**` byte-exact and `*.sh` LF; added `*.png binary`. Other text files are checked out with CRLF on Windows, which all parsers handle (section 4). |

## 4. Fresh-clone test (Step 5)

### A. The committed state (`e514509`), as requested

```
git clone C:/Users/acese/Documents/reproducing-ascon-v1.2 %TEMP%\ascon-fresh-clone
npm ci; npm run typecheck; npm test; npm run kat:verify; npm run bench:ts -- --quick; npm run figures
```

| Step | Result |
|---|---|
| clone | 101 files; KAT files contain **0 CR bytes** despite `core.autocrlf=true` |
| `npm ci` | pass |
| `npm run typecheck` | pass |
| `npm test` | pass: **9 test files, 8886 tests** |
| `npm run kat:verify` | pass: all 5 files OK (checksums, record counts, first records, line endings **LF**); used the committed files (nothing downloaded) |
| `npm run bench:ts -- --quick` | pass; pinned (verified mask 4); recorded **`dirty=false`** although `kat:verify` had just regenerated a report, confirming the Milestone 4b dirty-flag fix |
| `npm run figures` | not available in this commit (it is a Milestone 5 script), as expected |

### B. The committed state plus the Milestone 5 changes

To test the new scripts as they will be after the commit, without committing: a second fresh clone,
the 32 changed/new working-tree files copied in, staged with `git add -A` (no commit), and every
file re-checked out from the index (`git checkout-index -a -f`) so the same line-ending conversion as a
real checkout applies (for example, `bench/results/ts/summary.csv` then has CRLF line endings).

| Step | Result |
|---|---|
| `npm ci` | pass |
| `npm run typecheck` | pass |
| `npm test` | pass: **10 test files, 8907 tests** |
| `npm run figures` | pass |
| `paper/` in the clone vs this repository | **byte-for-byte identical** (`diff -r`) |

Both temporary clones were deleted afterwards.

### Fixed

Nothing failed only in a clone, so no reproducibility fix was needed. During this milestone the
figure script itself was corrected after visual review (section 1), the paper's Table 19 values are
printed exactly as typed (`58`, not `58.0`), and `*.png binary` was added to `.gitattributes`.

## 5. Revisions (follow-up)

- **F2 decluttered:** shows only C opt64 (measured; solid lines, filled markers) for Ascon-128,
  Ascon-128a and Ascon-Hash, plus the paper's Table 19 values for Ascon-128 and Ascon-128a (dotted
  lines, open markers). C ref was removed from the figure; it stays in table T2. The two legends were
  merged into one two-column legend. The merged legend dropped the symbol outline (the open paper
  markers were invisible in it); the outline is now set explicitly.
- **All figures, less height:** the legend now sits 4 pt below the x-axis title (vega's default
  offset was 18 pt), and figures are sized as plot + axes + legend (`fit-x`: width fixed at exactly
  3.5 in, no forced total height). F4 and F5 use two-column / one-row legends with shorter labels;
  the captions say what the short labels mean. Width, the 8 pt minimum, grayscale cues and the
  "refuse on any vega warning" check are unchanged.
- **Captions** (`paper/figures/README.md`): F2 notes that the paper's "long" column is plotted at
  2048 B and that measured values are estimated core cycles/byte (TSC cycles x 5.0/2.0 GHz) and that
  ref is in T2; F3 notes that the IQR error bars are present but smaller than the line width; F4 says
  the TS series are Ascon-AEAD128, the C series is Ascon-128a v1.2 (same rate and rounds, different
  byte order/IV), and that Node AEAD calls include the createCipheriv setup.
- **CITATION.cff:** given-names "Anthon Chris Ellys S.", family-names "Sepacio". `LICENSE` keeps
  "Anthon Chris Ellys Sierra Sepacio".
- **Checks:** `npm run figures` run twice: byte-identical output (hash of all files in `paper/`
  equal). Tables are unchanged by these revisions. `npm test` passes (see the end of this report).

New figure sizes (width x height, inches; PNG pixels at 600 dpi):

| Figure | Before | After |
|---|---|---|
| F1 `ratios` | 3.50 x 2.99 | 3.50 x 2.71 (2100 x 1625 px) |
| F2 `c-cpb-vs-size` | 3.50 x 3.47 | 3.50 x 3.03 (2100 x 1817 px) |
| F3 `permutation-tiers` | 3.50 x 2.78 | 3.50 x 2.19 (2100 x 1317 px) |
| F4 `ns-per-byte` | 3.50 x 3.47 | 3.50 x 3.22 (2100 x 1933 px) |
| F5 `mode-share` | 3.50 x 3.06 | 3.50 x 2.56 (2100 x 1533 px) |

## 6. Remaining issues

- **Paper values:** the Table 19 numbers and the "~2" Ascon-Hash ratio are hand-typed and still
  need to be checked against the J. Cryptology PDF.
- **Author name in `CITATION.cff`:** resolved; now given-names "Anthon Chris Ellys S.", family-names
  "Sepacio" (see section 5).
- **Two runs, two speedup values:** the README cites the tuned-permutation speedup as 26.1x from
  `reports/milestone-4.md` (final benchmark run); `reports/perf-diagnosis.md` reports 26.7x from its
  separate diagnosis run. Both are cited with their source.
- **LaTeX tables** were generated but not compiled here (no LaTeX toolchain was used); they use only
  `tabular`, `\hline`, `$\times$`, `$\sim$` and a `p{}` column.
- **Estimated core cycles** remain an estimate based on one measured core frequency.
- **`npm run report:m2` / `report:m3` regenerate committed reports** (timestamps and commit lines);
  they were not run in this milestone.
- **opentype.js 2.0** fails when shaping text with DejaVu Sans (an unsupported GSUB lookup), so the
  figure script sums per-character advance widths instead. This affects only layout measurement, not
  the rendered glyphs.
