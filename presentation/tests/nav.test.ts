import { describe, expect, it } from "vitest";
import { FROM_PAPER, SLIDES, TOTAL_TARGET } from "@/content/talk";
import {
  applyNav,
  clampPos,
  formatHash,
  isTypingTarget,
  keyAction,
  nextPos,
  parseHash,
  prevPos,
  wheelAction,
  type Pos,
} from "@/lib/nav";

// Three slides with 2, 0 and 1 build steps.
const COUNTS = [2, 0, 1];

describe("next / prev across steps and slides", () => {
  it("next reveals the steps of a slide, then moves to step 0 of the next slide", () => {
    const seen: Pos[] = [];
    let p: Pos = { slide: 0, step: 0 };
    for (let i = 0; i < 6; i++) {
      p = nextPos(p, COUNTS);
      seen.push(p);
    }
    expect(seen).toEqual([
      { slide: 0, step: 1 },
      { slide: 0, step: 2 },
      { slide: 1, step: 0 },
      { slide: 2, step: 0 },
      { slide: 2, step: 1 },
      { slide: 2, step: 1 }, // stays at the end
    ]);
  });

  it("prev hides the last step, then goes to the previous slide fully built", () => {
    const seen: Pos[] = [];
    let p: Pos = { slide: 2, step: 1 };
    for (let i = 0; i < 6; i++) {
      p = prevPos(p, COUNTS);
      seen.push(p);
    }
    expect(seen).toEqual([
      { slide: 2, step: 0 },
      { slide: 1, step: 0 },
      { slide: 0, step: 2 },
      { slide: 0, step: 1 },
      { slide: 0, step: 0 },
      { slide: 0, step: 0 }, // stays at the start
    ]);
  });

  it("next then prev returns to the same place", () => {
    const counts = SLIDES.map((s) => s.steps.length);
    let p: Pos = { slide: 0, step: 0 };
    const path: Pos[] = [p];
    for (;;) {
      const n = nextPos(p, counts);
      if (n.slide === p.slide && n.step === p.step) {
        break;
      }
      p = n;
      path.push(p);
    }
    // Every step of every slide is visited exactly once going forward.
    expect(path.length).toBe(counts.reduce((a, c) => a + c + 1, 0));
    for (let i = path.length - 1; i > 0; i--) {
      expect(prevPos(path[i] as Pos, counts)).toEqual(path[i - 1]);
    }
  });

  it("rapid presses land on the right step (each press applies to the latest position)", () => {
    let p: Pos = { slide: 0, step: 0 };
    for (let i = 0; i < 4; i++) {
      p = applyNav(p, { type: "next" }, COUNTS);
    }
    expect(p).toEqual({ slide: 2, step: 0 });
    p = applyNav(p, { type: "prev" }, COUNTS);
    p = applyNav(p, { type: "prev" }, COUNTS);
    expect(p).toEqual({ slide: 0, step: 2 });
  });

  it("Home and End go to the first and last slide", () => {
    expect(applyNav({ slide: 1, step: 0 }, { type: "first" }, COUNTS)).toEqual({ slide: 0, step: 0 });
    expect(applyNav({ slide: 0, step: 1 }, { type: "last" }, COUNTS)).toEqual({ slide: 2, step: 0 });
  });

  it("positions are clamped", () => {
    expect(clampPos({ slide: 9, step: 9 }, COUNTS)).toEqual({ slide: 2, step: 1 });
    expect(clampPos({ slide: -1, step: -3 }, COUNTS)).toEqual({ slide: 0, step: 0 });
  });
});

describe("URL hash #/slide/step", () => {
  it("round-trips and accepts #/n as step 0", () => {
    expect(formatHash({ slide: 5, step: 2 })).toBe("#/6/2");
    expect(parseHash("#/3/1", COUNTS)).toEqual({ slide: 2, step: 1 });
    expect(parseHash("#/2", COUNTS)).toEqual({ slide: 1, step: 0 });
    expect(parseHash("#/1/9", COUNTS)).toEqual({ slide: 0, step: 2 });
    expect(parseHash("#/0", COUNTS)).toBeNull();
    expect(parseHash("#/4", COUNTS)).toBeNull();
    expect(parseHash("#x", COUNTS)).toBeNull();
  });
});

describe("keys", () => {
  const act = (key: string, extra: Partial<Parameters<typeof keyAction>[0]> = {}) => keyAction({ key, targetTag: "BODY", ...extra })?.type ?? null;

  it("maps the navigation keys", () => {
    for (const k of ["ArrowRight", "ArrowDown", "PageDown", "Enter", " "]) {
      expect(act(k)).toBe("next");
    }
    for (const k of ["ArrowLeft", "ArrowUp", "PageUp", "Backspace"]) {
      expect(act(k)).toBe("prev");
    }
    expect(act(" ", { shiftKey: true })).toBe("prev");
    expect(act("Home")).toBe("first");
    expect(act("End")).toBe("last");
    expect(act("p")).toBe("presenter");
    expect(act("F")).toBe("fullscreen");
    expect(act("m")).toBe("motion");
    expect(act("M")).toBe("motion");
  });

  it("typing in a demo input never navigates", () => {
    for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) {
      for (const k of ["ArrowRight", "ArrowLeft", " ", "Enter", "Backspace", "Home", "End", "m", "p", "5"]) {
        expect(keyAction({ key: k, targetTag: tag })).toBeNull();
      }
    }
    expect(keyAction({ key: "ArrowRight", targetTag: "DIV", targetEditable: true })).toBeNull();
    expect(isTypingTarget("INPUT", false)).toBe(true);
    expect(isTypingTarget("BUTTON", false)).toBe(false);
  });

  it("Space / Enter on a focused button press the button instead", () => {
    expect(keyAction({ key: " ", targetTag: "BUTTON" })).toBeNull();
    expect(keyAction({ key: "Enter", targetTag: "BUTTON" })).toBeNull();
    expect(keyAction({ key: "ArrowRight", targetTag: "BUTTON" })?.type).toBe("next");
  });

  it("modifier shortcuts are left to the browser", () => {
    expect(keyAction({ key: "ArrowRight", ctrlKey: true })).toBeNull();
    expect(keyAction({ key: "r", metaKey: true })).toBeNull();
  });

  it("digits then Enter jump to a slide", () => {
    expect(keyAction({ key: "7" })).toEqual({ type: "digit", digit: "7" });
    expect(keyAction({ key: "Enter" }, true)?.type).toBe("jump");
  });
});

describe("wheel", () => {
  it("never navigates and blocks page scroll (except Ctrl+wheel zoom)", () => {
    expect(wheelAction({})).toEqual({ action: null, preventDefault: true });
    expect(wheelAction({ ctrlKey: true })).toEqual({ action: null, preventDefault: false });
  });
});

describe("talk config", () => {
  it("targets: slide 3 is 1:05, slide 10 is 0:40, total 9:50", () => {
    expect(SLIDES[2]?.target).toBe(65);
    expect(SLIDES[9]?.target).toBe(40);
    expect(TOTAL_TARGET).toBe(590);
  });

  it("every slide has build steps with unique ids", () => {
    for (const s of SLIDES) {
      expect(s.steps.length, s.id).toBeGreaterThan(0);
      expect(new Set(s.steps.map((x) => x.id)).size, s.id).toBe(s.steps.length);
    }
  });

  it("research questions use the final paper's wording", () => {
    const [rq1, rq2, rq3] = FROM_PAPER.researchQuestions;
    expect(rq1?.label).toBe("Functional Correctness");
    expect(rq1?.full).toBe(
      "Can an independent TypeScript implementation developed from the published specification reproduce the official known-answer test (KAT) results for Ascon-128, Ascon-128a, and Ascon-Hash, and subsequently support Ascon-AEAD128 and Ascon-Hash256 under NIST SP 800-232 through documented implementation adjustments?",
    );
    expect(rq2?.label).toBe("Performance Reproducibility");
    expect(rq2?.full).toBe(
      "Can the selected software performance trends reported in Table 19 of the original study be reproduced on a modern x86-64 computing platform using the original designers' C implementation, particularly the relative computational costs of Ascon-128, Ascon-128a, and Ascon-Hash?",
    );
    expect(rq3?.label).toBe("Implementation and Performance Extension");
    expect(rq3?.full).toBe(
      "How does the computational performance of an independent TypeScript implementation compare with the optimized C implementation and the native AES-128-GCM and ChaCha20-Poly1305 implementations available through Node.js, and to what extent can profiling-guided optimization reduce the observed performance gap?",
    );
  });
});
