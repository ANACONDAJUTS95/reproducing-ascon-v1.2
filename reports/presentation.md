# Presentation site (`presentation/`)

An interactive 13-slide deck for a 10-minute talk with two presenters, Ace and
Feranz. It is a static Next.js site in `presentation/`, with its own
`package.json` and lockfile. How to run, the presenter keys and deployment are
in `presentation/README.md`.

## What was built

- **Engine.**
  - 16:9 slides on a fixed 1920x1080 canvas, scaled to the window with letterboxing.
  - Dark theme by default, with a light toggle (L).
  - Navigation: arrows, Space, Page Up/Down, Home/End, a slide number then
    Enter, clicks on the slide edges, a clickable progress bar, and the URL hash
    (`#/5`). F toggles fullscreen.
  - Presenter mode (P):
    - fact-bullet notes, slide number, presenter, next slide;
    - three timers (this slide, the presenter's section, the whole talk), each
      green within target, amber past it, red past 125 %;
    - an optional audience window kept in sync over BroadcastChannel.
  - A presenter badge on every slide.
- **Live widgets** use the code in `src/`:
  - a permutation stepper (constant addition, S-box and linear layer, round by
    round, for p&#185;&#178;);
  - a KAT check of 100 official records in a Web Worker;
  - an AEAD demo comparing Ascon-128a (v1.2) and Ascon-AEAD128 (SP 800-232),
    with a one-bit flip and a cross-version decrypt;
  - the workload model W = b/(r/8), computed from `src/variants.ts`;
  - a p&#185;&#178; timing run in a Web Worker, labelled "Your browser, not our
    test machine".
  - The two Web Worker widgets have a spinner, a Skip button and a timeout. On
    Skip or timeout they show the recorded result from the repository.
- **Data.**
  - `presentation/scripts/prebuild.ts` runs before every dev, build, typecheck
    and test. It writes `presentation/data/site-data.json` from these files:
    - `bench/results/probe/summary.json` and `bench/config.json`;
    - `reports/milestone-3.md`, `milestone-4.md`, `milestone-5.md` and `perf-diagnosis.md`;
    - `paper/tables/t1`, `t2`, `t2b`, `t3`, `t4`, `t5`;
    - the KAT files and their `SOURCE.md`;
    - `scripts/selftest.ts`, `CITATION.cff`, `package.json`, `.gitattributes`
      and `docs/version-differences.md`.
  - It also copies the five figure PNGs into `presentation/public/figures/`.
  - KAT subset: 20 records per file at index round(i*(N-1)/19), so Count 1 and
    the last record are always included.
  - The QR code for the repository URL is generated at build time as SVG.
  - Every number on a slide comes from these files. The only exception is
    the original paper's Table 19, labelled "Dobraunig et al. 2021, Table 19".
    Those values are read from `paper/tables/t2-table19-comparison.md`, not typed
    by hand.
  - One value comes from git history, not the current reports: the Energy Saver
    comparison (see Mismatches). The committed
    `presentation/content/history-snapshot.json` is the fallback when the
    history is unavailable, for example on a shallow clone.
- **Presenter split.** It lives in one file, `presentation/content/talk.ts`.

| # | Slide | Presenter | Target |
|---|---|---|---|
| 1 | Title | Ace & Feranz | 0:15 |
| 2 | Why Ascon? | Ace | 0:45 |
| 3 | How Ascon works: the permutation | Ace | 1:15 |
| 4 | What we reproduced | Ace | 0:40 |
| 5 | Correctness: official test vectors | Ace | 1:00 |
| 6 | Live demo: two versions of Ascon | Ace | 1:00 |
| 7 | A simple theory model | Feranz | 0:50 |
| 8 | Reproducing Table 19: ratios | Feranz | 1:00 |
| 9 | TypeScript performance | Feranz | 1:00 |
| 10 | Why was it slow? Profiling surprises | Feranz | 0:50 |
| 11 | Reproducibility lessons | Feranz | 0:40 |
| 12 | Limitations and conclusion | Feranz | 0:40 |
| 13 | Thank you / questions | Ace & Feranz | 0:15 |

Targets total 10:10: Ace's section 4:55 (slides 1-6), Feranz's section 5:15
(slides 7-13).

## Step 0: is `src/` browser-safe?

Yes, with no changes.

- `src/` has no `Buffer`, no `node:*` or built-in module imports, no
  `process`, `fs`, `path` or `crypto`.
- It works only on `Uint8Array` / `Uint32Array`, and on BigInt in the reference
  permutation and the hex helpers. Both are standard in current browsers.
- The only imports are relative, with Node ESM `.js` specifiers (`./constants.js`
  for `constants.ts`). That is the one point that needs bundler support (below).
- The per-step functions inside `src/permutation.ts` are private. The stepper
  therefore uses its own teaching decomposition in
  `presentation/lib/round-steps.ts`:
  - it re-implements the S-box and reuses `rotr64` and `ROTATIONS` from `src/`;
  - every round is checked against `src` `applyRound()`;
  - the final state is checked against `src` `permute(state, 12)` and the
    self-test vector from `scripts/selftest.ts`.
  The slide shows both checks live.

## How `src/` is imported

- `presentation/tsconfig.json` maps `@ascon/*` to `../src/*`.
  `presentation/lib/ascon.ts` is the only module that imports from it.
- Nothing is copied.
- The webpack build adds `resolve.extensionAlias` (`.js` to `.ts`) in
  `presentation/next.config.ts`, so the `.js` specifiers in `src/` resolve.
  `dev` and `build` therefore run with `--webpack`: Turbopack in Next 16.5 does
  not do this mapping, even for files inside the project.
- Vitest uses the same alias. `presentation/tests/ascon.test.ts` runs the
  in-browser code paths (KAT runner, AEAD demo cases, round decomposition) in
  Node.

## Root project changes

- `.gitignore`: added the site's build outputs and generated files
  (`node_modules/`, `.next/`, `out/`, `data/`, `public/figures/`,
  `next-env.d.ts`, `*.tsbuildinfo`).
- `vitest.config.ts` (new): the root had no Vitest config, so Vitest's default
  include would have picked up `presentation/tests`. It keeps Vitest's defaults
  and excludes `presentation/**`. The root test count is unchanged: 10 files,
  8,907 tests.
- `tsconfig.json`: unchanged. It includes only `src`, `test` and `scripts`.
- `README.md`: a short "Presentation" section and one line in the layout block.
  No numbers changed.
- Nothing in `src/`, `test/`, `bench/` or `paper/` was changed. In `reports/`,
  only this file was added.

## Test results (2026-12-07)

| Check | Result |
|---|---|
| `presentation`: `npm run typecheck` | clean |
| `presentation`: `npm test` | 2 files, 15 tests passed |
| `presentation`: `npm run build` | static export, no errors or warnings |
| root: `npm run typecheck` | clean |
| root: `npm test` | 10 files, 8,907 tests passed |
| root: `npm run kat:verify` | ALL KAT FILES VERIFIED (5,317/5,317, checksums match) |

**`kat:verify` side effect.** `npm run kat:verify` rewrites
`reports/kat-verification.md`, filling in the machine it runs on. This check
ran on a different machine from the benchmark machine. The rewritten file was
restored to its committed version, so `reports/` is unchanged apart from this
file. The two `SOURCE.md` files it also writes came out identical.

Browser checks used headless Chrome against the static export (`npx serve out`):

- **Layout.** There is no overflow at 1920x1080 or 1280x720 for any slide or
  widget state: 24 states x 2 sizes. The states include:
  - the stepper mid-round and after 12 rounds;
  - KAT run and Skip;
  - AEAD honest, flipped and cross-version;
  - both paper-figure toggles;
  - timing run and Skip.
  The deck's own overflow detector flags any element outside the canvas.
  An injected wide element confirmed it works.
- **Live results.**
  - KAT subset: 100/100 records passed in the browser.
  - Stepper: 12/12 rounds equal `applyRound()`; the final state equals the
    paper self-test vector and `permute()`.
  - Bit flip and cross-version decrypt: both return `null`.
  - The timing widget ran.
- **Keyboard only.**
  - Arrows go through all 13 slides; Home returns to slide 1; `6` Enter jumps
    to slide 6.
  - Tab reaches the controls, with a visible 4 px focus ring.
  - Slide keys are ignored while typing in a text field.
  - P opens presenter mode, and navigation works inside it.
- **Offline.** Every request went to localhost. The only absolute URLs in
  `out/` are XML namespaces, framework error-message links, and the repository
  and ascon-c URLs shown as text.
- **Contrast** (WCAG 2 formula, page / card). Every text colour is at least
  4.5:1 in both themes:
  - lowest dark: 5.9 (`bad` on card);
  - lowest light: 4.7 (`paper`, `ok` and `warn` on card).
  - The ratios are listed in `presentation/app/globals.css`.

## Mismatches and notes

Where the talk outline and the repository differ, the slides show the
repository value.

1. **"~2" for Hash / Ascon-128.**
   - `paper/tables/t3-ratios.md` gives **1.93**, computed from the printed one-decimal getcycles values.
   - `paper/tables/t2b-c-precision.md` gives **1.97** from raw cycles per message.
   - Slide 8 shows 1.97 with "(printed: 1.93)". Slide 11 explains the difference.
2. **"~145x" readable TypeScript vs C.**
   - 145x is the long-message Ascon-128 encrypt value in `reports/milestone-4.md` section 5c.
   - `paper/tables/t4-ts-summary.md` rounds to at most 144x.
   - The slide uses 145x and cites section 5c.
3. **"37-74 %" mode-layer share.**
   - `reports/milestone-4.md` section 5g gives **37.2 % to 73.5 %**: 73.5 % at 1 B, 71.9 % at 0 B, 37.2 % at 16384 B.
   - `reports/perf-diagnosis.md` has a different run (71.4 % to 39.4 %).
   - The slide uses section 5g and labels it as such.
4. **Windows Energy Saver "~2.5x".**
   - This is no longer in the current reports. It is in the git history of `reports/milestone-4.md`:
     - readable p&#185;&#178; **8,156 ns** at `4e10649`;
     - **3,233 ns** at `1d462c1`, after Energy Saver was switched off;
     - ratio **2.52x**.
   - The build reads this with `git show`, or uses the committed snapshot.
5. **Not in the repository; check these against the paper.** They are kept
   in `presentation/content/talk.ts` (`TALK`, `FROM_PAPER`):
   - the talk title and subtitle;
   - the RQ1-RQ3 wording;
   - the timeline dates: CAESAR 2019, NIST selection February 2023, SP 800-232
     13 August 2025. The repository has only "August 2025".
6. **Measured, not claimed.**
   - The "core cycles" on slide 8 are estimates: TSC x 5.002 / 1.996205 GHz = x2.51, from `bench/results/probe/summary.json` and `bench/config.json`.
   - The slide says so. Ratios do not need the conversion.
