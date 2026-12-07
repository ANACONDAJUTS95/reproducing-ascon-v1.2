import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SLIDES } from "@/content/talk";
import { StepProvider } from "@/components/deck/steps";
import { SLIDE_COMPONENTS } from "@/components/slides/registry";
import { modeShareRange, pctRange } from "@/lib/derived";
import { site } from "@/lib/site";

/** Server-render one slide with `revealed` steps shown. */
function render(i: number, revealed: number): string {
  const s = SLIDES[i];
  if (s === undefined) {
    throw new Error(`no slide ${i}`);
  }
  const Component = SLIDE_COMPONENTS[s.id];
  if (Component === undefined) {
    throw new Error(`no component for ${s.id}`);
  }
  return renderToStaticMarkup(
    <StepProvider value={{ ids: s.steps.map((x) => x.id), revealed, motion: false }}>
      <Component meta={s} number={i + 1} total={SLIDES.length} active />
    </StepProvider>,
  );
}

const stepIds = (html: string) => new Set([...html.matchAll(/data-step="([^"]+)"/g)].map((m) => m[1]));
const shownIds = (html: string) =>
  new Set([...html.matchAll(/data-step="([^"]+)" data-shown="(true|false)"/g)].filter((m) => m[2] === "true").map((m) => m[1]));

describe("build steps in the slide components", () => {
  it.each(SLIDES.map((s, i) => [s.id, i] as const))("%s: the steps in talk.ts are exactly the steps on the slide", (_id, i) => {
    const html = render(i, 0);
    const configured = new Set(SLIDES[i]?.steps.map((x) => x.id));
    expect(stepIds(html)).toEqual(configured);
  });

  it.each(SLIDES.map((s, i) => [s.id, i] as const))("%s: steps appear one at a time in the configured order", (_id, i) => {
    const ids = SLIDES[i]?.steps.map((x) => x.id) ?? [];
    for (let k = 0; k <= ids.length; k++) {
      expect(shownIds(render(i, k))).toEqual(new Set(ids.slice(0, k)));
    }
  });
});

describe("content", () => {
  it("slide 10 shows the mode-layer share as one range from the data", () => {
    const m = modeShareRange(site);
    const range = pctRange(m.min.text, m.max.text);
    expect(range).toBe(`${m.min.value}–${m.max.value} %`);
    const html = render(9, SLIDES[9]?.steps.length ?? 0);
    expect(html).toContain(range);
  });

  it("slide 4 shows the RQ labels and summaries; the full wording is in the step notes", () => {
    const html = render(3, SLIDES[3]?.steps.length ?? 0);
    expect(html).toContain("Functional Correctness");
    expect(html).toContain("Performance Reproducibility");
    expect(html).toContain("Implementation and Performance Extension");
    const notes = SLIDES[3]?.steps.map((x) => (typeof x.note === "function" ? x.note(site) : x.note)).join(" ");
    expect(notes).toContain("through documented implementation adjustments?");
    expect(notes).toContain("reduce the observed performance gap?");
  });
});
