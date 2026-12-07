"use client";

import { motion } from "framer-motion";
import { createContext, useContext, type ReactNode } from "react";

/**
 * Motion constants, the same feel as the earlier ECC lecture site
 * (components/ui/Reveal.tsx there): one ease-out curve for everything, items
 * fade in while rising and un-blurring.
 */
export const EASE = [0.22, 1, 0.36, 1] as const;
export const SLIDE_SECONDS = 0.5;
export const STEP_SECONDS = 0.5;

interface StepState {
  /** Build-step ids of this slide, in reveal order (from content/talk.ts). */
  readonly ids: readonly string[];
  /** How many steps are revealed (0 = title only). */
  readonly revealed: number;
  /** False with reduced motion or after pressing M: changes are instant. */
  readonly motion: boolean;
}

const StepContext = createContext<StepState>({ ids: [], revealed: 0, motion: true });
const MotionContext = createContext(true);

export function StepProvider({ value, children }: { value: StepState; children: ReactNode }) {
  return (
    <MotionContext.Provider value={value.motion}>
      <StepContext.Provider value={value}>{children}</StepContext.Provider>
    </MotionContext.Provider>
  );
}

export function useMotionOn(): boolean {
  return useContext(MotionContext);
}

/** Whether step `id` is shown, and whether it is the step revealed last. */
export function useStep(id: string): { shown: boolean; current: boolean; known: boolean } {
  const { ids, revealed } = useContext(StepContext);
  const i = ids.indexOf(id);
  if (i < 0) {
    // Not listed in talk.ts: always visible, so a missing id never hides content.
    return { shown: true, current: false, known: false };
  }
  return { shown: i < revealed, current: i === revealed - 1, known: true };
}

/** Id of the step revealed last, if any. */
export function useCurrentStepId(): string | undefined {
  const { ids, revealed } = useContext(StepContext);
  return revealed > 0 ? ids[revealed - 1] : undefined;
}

const tags = {
  div: motion.div,
  li: motion.li,
  span: motion.span,
  section: motion.section,
} as const;

/**
 * One build step. Hidden steps keep their space (no layout jump), are
 * invisible to assistive tech and cannot take focus (inert).
 */
export function Step({
  id,
  children,
  className,
  as = "div",
}: {
  id: string;
  children: ReactNode;
  className?: string;
  as?: keyof typeof tags;
}) {
  const { shown } = useStep(id);
  const motionOn = useMotionOn();
  const Comp = tags[as] as typeof motion.div;
  return (
    <Comp
      data-step={id}
      data-shown={shown ? "true" : "false"}
      className={className}
      inert={!shown}
      aria-hidden={shown ? undefined : true}
      initial={false}
      animate={shown ? "shown" : "hidden"}
      variants={{
        hidden: {
          opacity: 0,
          y: motionOn ? 24 : 0,
          filter: motionOn ? "blur(6px)" : "blur(0px)",
          transition: { duration: motionOn ? 0.22 : 0, ease: EASE },
        },
        shown: {
          opacity: 1,
          y: 0,
          filter: "blur(0px)",
          transition: { duration: motionOn ? STEP_SECONDS : 0, ease: EASE },
          // Drop the filter afterwards: a lingering filter puts the element on
          // its own layer, and text on a scaled layer can render soft.
          transitionEnd: { filter: "none" },
        },
      }}
    >
      {children}
    </Comp>
  );
}

/** Prev / next callbacks for the small buttons in each slide's footer. */
export const DeckNavContext = createContext<{ prev: () => void; next: () => void }>({
  prev: () => undefined,
  next: () => undefined,
});
