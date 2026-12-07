"use client";

import { useEffect, useRef } from "react";

const KEYS: readonly (readonly [string, string])[] = [
  ["Right, Down, Page Down, Space, Enter", "next step, then next slide"],
  ["Left, Up, Page Up, Backspace, Shift+Space", "previous step, then previous slide"],
  ["Home / End", "first / last slide"],
  ["number, then Enter", "go to that slide"],
  ["F", "fullscreen"],
  ["P", "presenter mode (notes, step, timers)"],
  ["M", "motion on / off (background, transitions)"],
  ["T", "start / reset the timer"],
  ["L", "light / dark theme"],
  ["? or H", "this help"],
  ["Esc", "close help"],
];

export function HelpOverlay({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="w-[min(720px,92vw)] rounded-2xl border-2 border-line bg-elev p-6 text-fg"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-4 text-[26px] font-bold">Keyboard shortcuts</h2>
        <table className="w-full text-[18px]">
          <tbody>
            {KEYS.map(([k, v]) => (
              <tr key={k} className="border-t border-line">
                <td className="py-2 pr-4 font-mono font-semibold">{k}</td>
                <td className="py-2">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-[16px] text-muted">
          Two screens: press P, then &quot;Open audience window&quot; and drag it to the projector. Both windows follow the same slide;
          operate the live widgets in the audience window.
        </p>
        <button ref={closeRef} type="button" onClick={onClose} className="mt-4 rounded-lg border-2 border-line bg-card px-4 py-2 text-[18px] font-semibold">
          Close
        </button>
      </div>
    </div>
  );
}
