# Presentation site

An interactive slide deck for a 10-minute talk on the study (13 slides,
two presenters). It is a static Next.js site that:

- runs the repository's own code from `../src` (imported, not copied) for the
  live widgets: permutation stepper, KAT check, AEAD demo, p&#185;&#178; timing;
- shows only numbers read at build time from `../bench/results`, `../reports`,
  `../paper/tables` and the KAT files. The one exception is the original
  paper's Table 19 values, which come from `../paper/tables/t2-table19-comparison.md`
  and are labelled "Dobraunig et al. 2021, Table 19";
- makes no network requests at runtime (no CDN, web fonts or analytics), so it
  works offline.

It has its own `package.json` and lockfile. The root project does not depend on it.

## Run

Node 22.12+ (or 24+). From this folder:

```sh
npm install
npm run dev        # http://localhost:3000, live reload
npm run build      # static export into out/
npm run serve      # serves out/ on http://localhost:3000 (same as npm start)
npm run typecheck
npm test
```

Every one of these first runs `npm run data` (`scripts/prebuild.ts`), which:

- reads the repository results and writes `data/site-data.json`;
- picks a KAT subset: 20 records per KAT file, evenly spaced, always including
  Count 1 and the last record, so 100 records in all;
- copies the five figures from `../paper/figures/*.png` into `public/figures/`.

`data/` and `public/figures/` are regenerated on every run and are gitignored.
If a result file changes, rebuild and the slides follow.

To check the built site offline, open `out/` with `npm run serve` (or any static
server). Opening `out/index.html` straight from disk does not work, because
Web Workers need http.

## Presenter keys

| Key | Action |
|---|---|
| Right, Down, Page Down, Space | next slide |
| Left, Up, Page Up, Shift+Space | previous slide |
| Home / End | first / last slide |
| number, then Enter | go to that slide |
| F | fullscreen |
| P | presenter mode: notes, slide number, presenter, timers, next slide |
| T | start / reset the timer |
| L | light / dark theme |
| ? or H | key help |
| Esc | close help |

Other ways to move:

- click the left or right edge of the slide;
- click a segment of the progress bar;
- use the controls bar that appears when you move the mouse.

The URL hash tracks the slide (`#/5`), so a link can open any slide.

**Timers.** The timer starts automatically when you leave slide 1. Presenter
mode shows three timers: this slide, the current presenter's section, and the
whole talk. Each is green while within its target, amber once past it, and red
past 125 % of it.

**Two screens.**

1. Press P on the laptop, then "Open audience window".
2. Drag that window to the projector and press F there.

The two windows stay on the same slide in both directions (BroadcastChannel).
Clicks inside the live widgets are not mirrored, so run the demos in the
audience window.

**Live widgets.**

- Every widget has a Skip button. Skip shows the recorded result from the repo.
- The KAT check and the timing run fall back to the recorded result if they
  take too long (15 s / 20 s).
- The timing widget is labelled "Your browser, not our test machine". Its
  numbers are never compared with the recorded ones.

## Changing the presenter split

All talk metadata lives in one file: `content/talk.ts`.

- `PRESENTERS`: names shown on the badges.
- `SLIDES`: one entry per slide, in order. Each entry has:
  - `presenter`: `"ace"`, `"feranz"` or `"both"`; this is what the badge shows;
  - `section`: whose section timer the slide counts toward;
  - `target`: the target time in seconds;
  - `notes`: the bullets shown in presenter mode.
- To move a slide to the other presenter, change its `presenter` and `section`.
- To reorder slides, move the entries. The slide components are looked up by
  `id` in `components/slides/registry.ts`.

The section and total targets are summed from the entries, so they need no
separate update. The notes take their numbers from the build data, so do not
type measured values into them.

## Deploying to Vercel

1. Import the GitHub repository in Vercel.
2. Set **Root Directory** to `presentation`.
3. Keep "Include files outside the root directory in the Build Step" enabled
   (the default). The build reads `../src`, `../bench`, `../reports`,
   `../paper`, `../test/kat`, `../scripts/selftest.ts`, `../docs`,
   `../CITATION.cff`, `../package.json` and `../.gitattributes`.
4. Framework preset: Next.js. Build command: `npm run build` (the default).
   Nothing else is needed; the site is a static export.

The Windows Energy Saver lesson on slide 11 compares two versions of
`reports/milestone-4.md` in git history. Vercel clones shallowly, so the
build then uses `content/history-snapshot.json`. That file is checked
against git on every local build where the history is available. To refresh
it, run `npm run snapshot:history`.

## How `../src` is imported

`tsconfig.json` maps `@ascon/*` to `../src/*`. `lib/ascon.ts` is the only file
that imports from it. The code in `src/` uses Node-style ESM specifiers
(`./constants.js` for `constants.ts`). The webpack build resolves these with
`resolve.extensionAlias` in `next.config.ts`. That is why `dev` and `build`
pass `--webpack`: Turbopack in Next 16.5 does not map `.js` to `.ts`. `src/`
itself uses no Node-only APIs (typed arrays only), so the same code runs in
the browser and in the Web Workers unchanged.

## Layout

```
app/                  Next.js entry (layout, page, global styles and theme tokens)
components/deck/      slide engine: Deck, Stage (16:9 scaling), presenter panel, help
components/slides/    the 13 slides (PartAce.tsx, PartFeranz.tsx) and the registry
components/widgets/   permutation stepper, KAT check, AEAD demo, workload, charts, timing
content/talk.ts       presenters, slide order, targets, notes  <- edit this for the split
content/history-snapshot.json   fallback for the git-history lesson
lib/                  data types, ../src re-exports, KAT runner, round decomposition
scripts/              prebuild (extract.ts reads the repository files)
tests/                vitest: data extraction and the in-browser code paths
workers/              Web Workers for the KAT check and the timing run
```
