import type { ReactNode } from "react";
import { formatTime } from "../../lib/timecode";
import { hasSelection, type ToolContext } from "./context";

export function Section({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {note && <p className="dim small card-note">{note}</p>}
      {children}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row-field" role="group" aria-label={label}>
      <span>{label}</span>
      <div>{children}</div>
    </div>
  );
}

export function Select<T extends string | number>({
  value, onChange, options, label,
}: { value: T; onChange: (v: T) => void; options: [T, string][]; label?: string }) {
  return (
    <select aria-label={label} value={String(value)} onChange={(e) => {
      const found = options.find(([v]) => String(v) === e.target.value);
      if (found) onChange(found[0]);
    }}>
      {options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
    </select>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export function NumberField({ value, onChange, min, max, step = 1, label, width = 64 }: {
  value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; label: string; width?: number;
}) {
  return (
    <input
      type="number" aria-label={label} className="num" style={{ width }} value={value} min={min} max={max} step={step}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n)));
      }}
      onKeyDown={(e) => e.stopPropagation()}
    />
  );
}

/** Whole video, or the current IN–OUT selection. */
export function RangeChoice({ ctx, useSel, setUseSel }: { ctx: ToolContext; useSel: boolean; setUseSel: (b: boolean) => void }) {
  const sel = hasSelection(ctx);
  return (
    <div className="range-choice" role="radiogroup" aria-label="Range">
      <label className={!useSel || !sel ? "on" : ""}>
        <input type="radio" checked={!useSel || !sel} onChange={() => setUseSel(false)} /> Whole video
      </label>
      <label className={useSel && sel ? "on" : ""} title={sel ? "" : "Set IN and OUT on the timeline first"}>
        <input type="radio" disabled={!sel} checked={useSel && sel} onChange={() => setUseSel(true)} />
        IN → OUT {sel ? <span className="dim">({formatTime(ctx.inPoint!, false)}–{formatTime(ctx.outPoint!, false)})</span> : <span className="dim">(not set)</span>}
      </label>
    </div>
  );
}
