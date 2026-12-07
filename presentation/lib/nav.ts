/**
 * Navigation logic of the deck, kept free of React and the DOM so it can be
 * unit-tested: positions (slide + build step), the URL hash, and how a key
 * press or wheel event is interpreted.
 *
 * A slide with n build steps has positions step = 0..n. Step 0 shows only the
 * title (and anything not marked as a step); step k shows the first k steps.
 */

export interface Pos {
  readonly slide: number;
  readonly step: number;
}

/** Number of build steps per slide (steps.length of each slide). */
export type StepCounts = readonly number[];

export function clampPos(p: Pos, counts: StepCounts): Pos {
  const slide = Math.max(0, Math.min(counts.length - 1, Math.trunc(p.slide)));
  const step = Math.max(0, Math.min(counts[slide] ?? 0, Math.trunc(p.step)));
  return { slide, step };
}

/** Next step; after the last step of a slide, step 0 of the next slide. Stops at the end. */
export function nextPos(p: Pos, counts: StepCounts): Pos {
  const c = clampPos(p, counts);
  if (c.step < (counts[c.slide] ?? 0)) {
    return { slide: c.slide, step: c.step + 1 };
  }
  if (c.slide < counts.length - 1) {
    return { slide: c.slide + 1, step: 0 };
  }
  return c;
}

/** Previous step; from step 0, the previous slide fully built. Stops at the start. */
export function prevPos(p: Pos, counts: StepCounts): Pos {
  const c = clampPos(p, counts);
  if (c.step > 0) {
    return { slide: c.slide, step: c.step - 1 };
  }
  if (c.slide > 0) {
    return { slide: c.slide - 1, step: counts[c.slide - 1] ?? 0 };
  }
  return c;
}

/** "#/6/2" = slide 6 (1-based), step 2. "#/6" means step 0. */
export function parseHash(hash: string, counts: StepCounts): Pos | null {
  const m = /^#\/(\d+)(?:\/(\d+))?$/.exec(hash);
  if (m === null) {
    return null;
  }
  const slide = Number(m[1]) - 1;
  if (slide < 0 || slide >= counts.length) {
    return null;
  }
  return clampPos({ slide, step: m[2] === undefined ? 0 : Number(m[2]) }, counts);
}

export function formatHash(p: Pos): string {
  return `#/${p.slide + 1}/${p.step}`;
}

export type Action =
  | { readonly type: "next" | "prev" | "first" | "last" }
  | { readonly type: "fullscreen" | "presenter" | "theme" | "timer" | "help" | "motion" | "escape" | "jump" }
  | { readonly type: "digit"; readonly digit: string };

export interface KeyInput {
  readonly key: string;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  /** Tag name of the event target (upper case, as in the DOM). */
  readonly targetTag?: string;
  readonly targetEditable?: boolean;
}

const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const ACTIVATABLE_TAGS = new Set(["BUTTON", "A", "SUMMARY"]);

/** True when the key press belongs to a form field the user is typing in. */
export function isTypingTarget(tag: string | undefined, editable: boolean | undefined): boolean {
  return editable === true || (tag !== undefined && TYPING_TAGS.has(tag));
}

/**
 * What a key press does, or null if the deck should ignore it (and leave the
 * browser default alone). `jumpPending` is true while digits for "go to slide"
 * have been typed.
 */
export function keyAction(e: KeyInput, jumpPending = false): Action | null {
  if (e.ctrlKey === true || e.metaKey === true || e.altKey === true) {
    return null;
  }
  if (isTypingTarget(e.targetTag, e.targetEditable)) {
    return null;
  }
  const key = e.key;
  if (/^\d$/.test(key)) {
    return { type: "digit", digit: key };
  }
  if (key === "Enter" && jumpPending) {
    return { type: "jump" };
  }
  if ((key === " " || key === "Enter") && e.targetTag !== undefined && ACTIVATABLE_TAGS.has(e.targetTag)) {
    return null; // the focused button or link handles it
  }
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
    case "PageDown":
    case "Enter":
      return { type: "next" };
    case " ":
      return { type: e.shiftKey === true ? "prev" : "next" };
    case "ArrowLeft":
    case "ArrowUp":
    case "PageUp":
    case "Backspace":
      return { type: "prev" };
    case "Home":
      return { type: "first" };
    case "End":
      return { type: "last" };
    case "f":
    case "F":
      return { type: "fullscreen" };
    case "p":
    case "P":
      return { type: "presenter" };
    case "l":
    case "L":
      return { type: "theme" };
    case "t":
    case "T":
      return { type: "timer" };
    case "m":
    case "M":
      return { type: "motion" };
    case "?":
    case "h":
    case "H":
      return { type: "help" };
    case "Escape":
      return { type: "escape" };
    default:
      return null;
  }
}

/**
 * Mouse wheel and trackpad scrolling never navigate. The deck cancels the
 * event so the page cannot scroll either, except Ctrl+wheel (browser zoom).
 */
export function wheelAction(e: { readonly ctrlKey?: boolean }): { readonly action: null; readonly preventDefault: boolean } {
  return { action: null, preventDefault: e.ctrlKey !== true };
}

/** Apply a navigation action to a position. Non-navigation actions return it unchanged. */
export function applyNav(p: Pos, action: Action, counts: StepCounts): Pos {
  switch (action.type) {
    case "next":
      return nextPos(p, counts);
    case "prev":
      return prevPos(p, counts);
    case "first":
      return { slide: 0, step: 0 };
    case "last":
      return { slide: counts.length - 1, step: 0 };
    default:
      return p;
  }
}
