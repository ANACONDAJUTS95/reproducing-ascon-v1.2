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
- **Contrast.** Superseded by the visual upgrade: see "Contrast" under
  "Visual upgrade" below.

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

## Visual upgrade (2026-12-07)

Transitions, step-by-step reveal, an animated background and new typography.
No number on any slide changed; they still come from the repository data files.

### 0. Previous presentations

- **`elliptic-curve-cryptography`** (found in `Documents/GitHub/`):
  - framer-motion 14.10.1 with one easing curve, `[0.22, 1, 0.36, 1]`;
  - reveal: fade-up (opacity 0, y 32, blur 6 px → visible, 0.7 s), stagger 0.09 s;
  - `MotionConfig reducedMotion="user"`;
  - background: three radial-gradient glows animated with transform and
    opacity only, plus a faint grid (opacity 0.035);
  - a math-driven SVG animation (the curve) as the hero;
  - fonts: Space Grotesk and JetBrains Mono via `next/font/google`.
- **`csc766m-pqc-migration`**: not found on this machine. The only match was an
  unrelated folder, `Anthropic-Cybersecurity-Skills/skills/performing-post-quantum-cryptography-migration`.
- **Reused here:** the same package (framer-motion), the same easing curve, the
  same fade-up-with-blur reveal (shortened to 0.5 s for a talk), the same
  reduced-motion handling, and the glows-plus-grid background. The
  math-driven hero idea became the p&#185;&#178; state lanes (see below).
  The fonts were not reused: `next/font/google` fetches at build time and the
  brief asked for IBM Plex or Inter, self-hosted.

### Libraries

| Package | Version | Why | Bundle impact |
|---|---|---|---|
| `framer-motion` | 15.0.1 | Same package as the earlier deck. Maintained, handles interrupted animations (fast key presses re-target mid-flight), `MotionConfig` for reduced motion. | its chunk is 48.2 KB gzipped |
| `@fontsource/ibm-plex-sans` | 5.3.1 | Self-hosted formal sans; latin subset only; weights 300, 400, 400 italic, 600, 700 | 5 WOFF2 files, 118.3 KB |
| `@fontsource/ibm-plex-mono` | 5.3.2 | Matching mono for code and hex; weights 400, 600 | 2 WOFF2 files, 30.2 KB |

Totals for `out/` before → after:

- JavaScript, gzipped: 321,306 → 374,191 bytes (+52.9 KB);
- CSS: 22,468 → 27,241 bytes raw (6,465 gzipped);
- fonts: 0 → 148,552 bytes (7 WOFF2 files, loaded from `/_next/static/media/`);
- Lighthouse total transfer for the page: 384 KiB.

**Background choice.** The background is a `<canvas>` drawn by a small
component (`components/deck/Background.tsx`), with the two glows as
framer-motion elements. No separate background package was added: the
particle and shader packages looked at would add 30-200 KB for an effect that
says nothing about the talk. The lanes show the five 64-bit words of a real
p&#185;&#178; run (computed with `../src`), each moving at a speed set by that
word's rotation amounts. Strips are pre-rendered once, so a frame is five
`drawImage` calls (0.042 ms per frame measured).

### Transitions and reveal

- Slide change: crossfade plus 72 px slide and scale 0.985 in the direction of
  travel, 0.5 s, ease-out (`[0.22, 1, 0.36, 1]`). The outgoing slide is
  `inert` at once, so input goes to the new slide immediately; a key press
  during a transition re-targets it.
- Step reveal: fade-up (opacity, y 24 px, blur 6 px), 0.5 s; hiding a step takes
  0.22 s. In bullet lists, earlier bullets dim while the newest is current.
- Hidden steps are `inert` and `aria-hidden`.
- No flash of unstyled content: the stage stays hidden until the fonts are
  loaded (`document.fonts.ready`, at most 1.5 s).
- Motion off (M, or reduced motion from the OS): all durations are 0, the
  background shows one static frame.

### Keyboard map

| Key | Action |
|---|---|
| Right, Down, Space, Enter, Page Down | next step, then next slide |
| Left, Up, Backspace, Page Up, Shift+Space | hide the last step, then previous slide |
| Home / End | first slide / last slide |
| number, then Enter | go to that slide |
| P | presenter mode ("step x / y" and the current step's note) |
| F | fullscreen |
| M | motion on / off (remembered) |
| T | timer start / reset |
| L | light / dark theme |
| ? or H | help; Esc closes it |

Keys are ignored while typing in an input, textarea, select or editable
element. Space and Enter on a focused button press the button. Ctrl, Alt and
Meta combinations go to the browser. The wheel and trackpad never scroll or
navigate (only the presenter notes panel scrolls). Subtle ‹ › buttons sit
next to the slide number. The hash is `#/slide/step`, for example `#/6/2`.

### Steps per slide

Defined in `presentation/content/talk.ts`; each live demo is one step.

| # | Slide | Steps | Count |
|---|---|---|---|
| 1 | title | authors, citation | 2 |
| 2 | why | b1, b2, b3, b4, timeline | 5 |
| 3 | permutation | viz | 1 |
| 4 | reproduced | paper, rq1, rq2, rq3, independence | 5 |
| 5 | correctness | kat | 1 |
| 6 | demo | demo | 1 |
| 7 | theory | formula, calc, ratios | 3 |
| 8 | table19 | r1, r2, r3, r4, cycles | 5 |
| 9 | ts-perf | tiers, speedups, gap, live | 4 |
| 10 | why-slow | profile, alloc, cause, mode, aes | 5 |
| 11 | lessons | energy, hybrid, rounding, drift, crlf | 5 |
| 12 | conclusion | limits, a1, a2, a3 | 4 |
| 13 | thanks | contact | 1 |
| | **total** | | **42** |

### Content fixes

- Targets: slide 3 is now 1:05, slide 10 is 0:40. Ace's section is 4:45; the
  total is **9:50**.
- Slide 10 shows the mode-layer share as one range, **37.2–73.5 %**. Both
  values were already on the slide; only the format changed.
- RQ1-RQ3: the slide shows a short label and a one-line summary. The full
  wording, exactly as given from the final paper, is in `researchQuestions`
  in `talk.ts` and in the presenter notes for steps rq1-rq3. A test checks the
  full wording character by character. This settles the RQ part of note 5
  above.

### Contrast

Text colours checked with the WCAG 2 formula on the page, on cards, and on
the worst pixel of the animated background (page + strongest glow + grid
line + glyph):

- dark: lowest is `bad` at 6.8 / 5.9 / 5.0; all others 6.5 or more;
- light: lowest is `bad` at 6.5 / 6.1 / 5.2; all others 5.7 or more;
- button text on the accent colour: 11.6 (dark), 7.6 (light).

To keep this margin, the light theme's accent, paper, measured, ok and warn
colours moved to the darker Tailwind 800 shades. The background strengths
(glow 7 % / 6 %, grid 0.025, glyph 0.045 / 0.035) were chosen by the same
calculation. The full table is in `presentation/app/globals.css`.

### Test results

- `presentation/`: typecheck clean; `npm test` **59 passed** (4 files: the
  15 existing tests plus 44 new navigation and step tests); `npm run build`
  with **0 warnings**.
- New tests cover next/prev through every step and back, rapid presses,
  Home/End, clamping, hash parsing and formatting, keys while typing, Space
  and Enter on buttons, modifier keys, the wheel, the new targets, unique
  step ids, that each slide renders exactly the steps listed in `talk.ts`,
  the slide 10 range and the exact RQ wording.
- Headless Chrome on the static export, at 1280x720, 1366x768 and 1920x1080,
  every slide and every step (165 positions): no overflow, no truncated
  text, no scrollbar, page never scrolled, active slide fully shown after
  the transition, no other slide visible, **0 requests to anything but
  localhost**, 0 console errors.
- Interaction: 12 rapid Right presses land on 4/1; 5 Left presses on 2/4;
  Backspace, End and Home as expected; 10 wheel events change nothing;
  reload restores `#/6/1`; typing in the slide 6 input does not navigate.
- Background: paused while the slide 9 benchmark runs (frame counter frozen)
  and during the slide 5 KAT check, running again after; M switches to a
  static frame and back; reduced motion starts with motion off and instant
  transitions.
- Frame time (headless, 1920x1080, motion on): 300 frames, average
  **16.67 ms**, p95 16.70 ms (60 fps); background drawing 0.042 ms per frame;
  no long tasks during step changes.
- Lighthouse 12.8.2 (desktop, headless): Performance **100**, Accessibility
  **100**, Best Practices **100**; FCP 0.5 s, LCP 0.7 s, TBT 0 ms, CLS 0.
- Root project unchanged: typecheck clean, `npm test` **8,907 passed**,
  `npm run kat:verify` all KAT files verified (`reports/kat-verification.md`
  restored afterwards).
