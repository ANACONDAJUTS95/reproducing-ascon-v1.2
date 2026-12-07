"use client";

import { useMemo, useState } from "react";
import {
  ASCON_128A_V12,
  ASCON_AEAD128_SP800_232,
  TAG_BYTES,
  bytesToHex,
  decrypt,
  encrypt,
  hexToBytes,
  type AeadVariant,
} from "@/lib/ascon";
import { Button, Verdict } from "../ui";

type Mode = "honest" | "flipped" | "cross";

interface Column {
  readonly variant: AeadVariant;
  readonly label: string;
  /** The other column's variant, for the cross-version decrypt. */
  readonly other: AeadVariant;
}

const COLUMNS: readonly Column[] = [
  { variant: ASCON_128A_V12, label: "Ascon v1.2 (2021)", other: ASCON_AEAD128_SP800_232 },
  { variant: ASCON_AEAD128_SP800_232, label: "NIST SP 800-232 (2025)", other: ASCON_128A_V12 },
];

const enc = new TextEncoder();
const dec = new TextDecoder();

function parseHex16(text: string): Uint8Array | null {
  const t = text.trim();
  if (!/^[0-9a-fA-F]{32}$/.test(t)) {
    return null;
  }
  try {
    return hexToBytes(t);
  } catch {
    return null;
  }
}

/** Hex with the byte at `mark` highlighted. */
function HexBytes({ bytes, mark }: { bytes: Uint8Array; mark?: number }) {
  const hex = bytesToHex(bytes).toLowerCase();
  return (
    <span className="font-mono break-all">
      {Array.from(bytes, (_b, i) => (
        <span key={i} className={i === mark ? "rounded bg-warn px-[2px] text-bg" : undefined}>
          {hex.slice(2 * i, 2 * i + 2)}
        </span>
      ))}
    </span>
  );
}

export function AeadDemo() {
  const [message, setMessage] = useState("Hello CSC766M!");
  const [keyHex, setKeyHex] = useState("000102030405060708090A0B0C0D0E0F");
  const [nonceHex, setNonceHex] = useState("101112131415161718191A1B1C1D1E1F");
  const [mode, setMode] = useState<Mode>("honest");

  const key = parseHex16(keyHex);
  const nonce = parseHex16(nonceHex);
  const ad = useMemo(() => enc.encode("CSC766M"), []);

  const results = useMemo(() => {
    const key = parseHex16(keyHex);
    const nonce = parseHex16(nonceHex);
    if (key === null || nonce === null) {
      return null;
    }
    const pt = enc.encode(message);
    return COLUMNS.map((c) => {
      const sealed = encrypt(c.variant, key, nonce, ad, pt);
      // "Flip one bit": lowest bit of the first byte (ciphertext, or tag if the message is empty).
      const tampered = sealed.slice();
      tampered[0] = (tampered[0] as number) ^ 0x01;
      const input = mode === "flipped" ? tampered : sealed;
      const opened = mode === "cross" ? decrypt(c.other, key, nonce, ad, sealed) : decrypt(c.variant, key, nonce, ad, input);
      return { column: c, sealed, shown: input, opened, ctLen: pt.length };
    });
  }, [keyHex, nonceHex, ad, message, mode]);

  const inputClass =
    "w-full rounded-xl border-2 border-line bg-elev px-5 py-3 text-fg outline-none focus-visible:border-accent";

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="grid grid-cols-[1.15fr_1fr_1fr] gap-5 text-[24px]">
        <label className="flex flex-col gap-2">
          <span className="font-semibold text-muted">Message (plaintext)</span>
          <input
            className={`${inputClass} text-[32px]`}
            value={message}
            maxLength={32}
            onChange={(e) => {
              setMessage(e.target.value);
              setMode("honest");
            }}
          />
        </label>
        <label className="flex flex-col gap-2">
          <span className="font-semibold text-muted">Key (16 bytes, hex)</span>
          <input
            className={`${inputClass} font-mono text-[22px] ${key === null ? "border-bad" : ""}`}
            value={keyHex}
            spellCheck={false}
            aria-invalid={key === null}
            onChange={(e) => setKeyHex(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-2">
          <span className="font-semibold text-muted">Nonce (16 bytes, hex)</span>
          <input
            className={`${inputClass} font-mono text-[22px] ${nonce === null ? "border-bad" : ""}`}
            value={nonceHex}
            spellCheck={false}
            aria-invalid={nonce === null}
            onChange={(e) => setNonceHex(e.target.value)}
          />
        </label>
      </div>

      <div className="flex items-center gap-4">
        <Button variant={mode === "honest" ? "primary" : "secondary"} onClick={() => setMode("honest")} aria-pressed={mode === "honest"}>
          Decrypt as sent
        </Button>
        <Button variant={mode === "flipped" ? "primary" : "secondary"} onClick={() => setMode("flipped")} aria-pressed={mode === "flipped"}>
          Flip one bit
        </Button>
        <Button variant={mode === "cross" ? "primary" : "secondary"} onClick={() => setMode("cross")} aria-pressed={mode === "cross"}>
          Cross-version decrypt
        </Button>
        <span className="ml-auto text-[22px] text-muted">Associated data: &quot;CSC766M&quot;</span>
      </div>

      {results === null ? (
        <p className="text-[30px] text-bad">Key and nonce must be exactly 32 hex digits each.</p>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-6">
          {results.map(({ column, shown, opened, ctLen }) => (
            <div key={column.variant.name} className="flex flex-col gap-3 rounded-2xl border-2 border-line bg-card p-6">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="text-[34px] font-bold">{column.variant.name}</h2>
                <span className="text-[22px] text-muted">{column.label}</span>
              </div>
              <div className="text-[24px] text-muted">
                {mode === "flipped" ? "Received (bit 0 of byte 0 flipped)" : "Ciphertext"} &middot; {ctLen} B
              </div>
              <div className="min-h-[48px] text-[34px] leading-snug">
                {ctLen === 0 ? (
                  <span className="text-muted">(empty)</span>
                ) : (
                  <HexBytes bytes={shown.slice(0, ctLen)} mark={mode === "flipped" ? 0 : undefined} />
                )}
              </div>
              <div className="text-[24px] text-muted">Tag &middot; {TAG_BYTES} B</div>
              <div className="text-[34px] leading-snug">
                <HexBytes bytes={shown.slice(ctLen)} mark={mode === "flipped" && ctLen === 0 ? 0 : undefined} />
              </div>
              <div className="mt-auto border-t-2 border-line pt-3 text-[28px]">
                {mode === "cross" && <div className="mb-1 text-[22px] text-muted">decrypt() with {column.other.name} instead:</div>}
                {opened === null ? (
                  <Verdict ok={false}>
                    <span>Tag rejected: decrypt() returned null, no plaintext released</span>
                  </Verdict>
                ) : (
                  <Verdict ok>
                    <span>Tag OK, plaintext: &ldquo;{dec.decode(opened)}&rdquo;</span>
                  </Verdict>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
