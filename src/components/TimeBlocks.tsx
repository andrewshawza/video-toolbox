import { useEffect, useRef, useState } from "react";
import { joinTime, roundMs, splitTime, type TimeParts } from "../lib/timecode";

type Seg = keyof TimeParts;

const SEGS: { key: Seg; len: number; max: number; unit: number; name: string }[] = [
  { key: "h", len: 2, max: 99, unit: 3600, name: "hours" },
  { key: "m", len: 2, max: 59, unit: 60, name: "minutes" },
  { key: "s", len: 2, max: 59, unit: 1, name: "seconds" },
  { key: "ms", len: 3, max: 999, unit: 0.001, name: "milliseconds" },
];

interface Props {
  value: number | null;
  onChange: (seconds: number) => void;
  max: number;
  /** Accessible prefix, e.g. "IN" gives "IN seconds". */
  label: string;
  compact?: boolean;
}

/**
 * HH : MM : SS . mmm as four editable blocks. Every edit commits at once
 * (clamped to 0..max), so leaving a block never loses what you typed.
 * Click a block and type, or use ↑/↓ (Shift = ×10) or the scroll wheel.
 */
export function TimeBlocks({ value, onChange, max, label, compact }: Props) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const wrap = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ seg: Seg; text: string } | null>(null);
  const parts = value === null ? null : splitTime(value);

  const commit = (t: number) => onChange(roundMs(Math.min(max, Math.max(0, t))));

  const nudge = (i: number, dir: number, big: boolean) => {
    setDraft(null);
    commit((value ?? 0) + dir * SEGS[i].unit * (big ? 10 : 1));
  };

  // Scroll wheel over a block nudges that block. Needs a non-passive
  // listener so the page doesn't scroll at the same time.
  const nudgeRef = useRef(nudge);
  nudgeRef.current = nudge;
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const i = refs.current.findIndex((r) => r === e.target);
      if (i < 0 || Math.abs(e.deltaY) < 1) return;
      e.preventDefault();
      nudgeRef.current(i, e.deltaY < 0 ? 1 : -1, e.shiftKey);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const focus = (i: number) => {
    const el = refs.current[Math.max(0, Math.min(SEGS.length - 1, i))];
    el?.focus();
    el?.select();
  };

  return (
    <div ref={wrap} className={`timeblocks${compact ? " compact" : ""}${value === null ? " empty" : ""}`}>
      {SEGS.map((seg, i) => {
        const shown =
          draft?.seg === seg.key ? draft.text : parts ? String(parts[seg.key]).padStart(seg.len, "0") : "";
        return (
          <span key={seg.key} className="tb-seg">
            {i > 0 && <span className="tb-sep">{seg.key === "ms" ? "." : ":"}</span>}
            <input
              ref={(el) => {
                refs.current[i] = el;
              }}
              aria-label={`${label} ${seg.name}`}
              className={`tb-${seg.key}`}
              inputMode="numeric"
              spellCheck={false}
              value={shown}
              placeholder={"-".repeat(seg.len)}
              size={seg.len}
              onFocus={(e) => e.target.select()}
              onBlur={() => setDraft(null)}
              onChange={(e) => {
                const text = e.target.value.replace(/\D/g, "").slice(-seg.len);
                setDraft({ seg: seg.key, text });
                if (text === "") return;
                const base = parts ?? { h: 0, m: 0, s: 0, ms: 0 };
                // Milliseconds typed as "5" mean 5 ms; "500" means 500 ms.
                commit(joinTime({ ...base, [seg.key]: Math.min(seg.max, Number(text)) }));
                if (text.length === seg.len && i < SEGS.length - 1) {
                  setDraft(null);
                  focus(i + 1);
                }
              }}
              onKeyDown={(e) => {
                const el = e.currentTarget;
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  nudge(i, e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
                  requestAnimationFrame(() => el.select());
                } else if (e.key === "ArrowLeft" && el.selectionStart === 0 && el.selectionEnd !== el.value.length) {
                  e.preventDefault();
                  focus(i - 1);
                } else if (e.key === "ArrowRight" && el.selectionEnd === el.value.length && el.selectionStart !== 0) {
                  e.preventDefault();
                  focus(i + 1);
                } else if (e.key === ":" || e.key === ".") {
                  e.preventDefault();
                  focus(i + 1);
                } else if (e.key === "Enter" || e.key === "Escape") {
                  el.blur();
                }
                e.stopPropagation();
              }}
            />
          </span>
        );
      })}
    </div>
  );
}
