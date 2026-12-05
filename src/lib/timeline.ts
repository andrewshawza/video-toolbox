/** Pure helpers for the zoomable timeline. */

export interface View {
  start: number;
  end: number;
}

/** Smallest visible span: 0.25 s across the bar is about 0.3 ms per pixel. */
export const MIN_SPAN = 0.25;

const STEPS = [
  0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5,
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600,
];

/** Tick spacing so labels are at least `minPx` apart. */
export function tickStep(span: number, widthPx: number, minPx = 80): number {
  const perPx = span / Math.max(1, widthPx);
  return STEPS.find((s) => s / perPx >= minPx) ?? 7200;
}

export function ticks(view: View, step: number): number[] {
  const out: number[] = [];
  const first = Math.ceil(view.start / step - 1e-9) * step;
  for (let t = first; t <= view.end + 1e-9 && out.length < 500; t += step) out.push(Math.round(t * 1000) / 1000);
  return out;
}

/** Label for a tick. Shows milliseconds only when the step needs them. */
export function tickLabel(t: number, step: number, duration: number): string {
  const total = Math.round(t * 1000);
  const h = Math.floor(total / 3_600_000);
  const m = Math.floor(total / 60_000) % 60;
  const s = Math.floor(total / 1000) % 60;
  const ms = total % 1000;
  const p2 = (n: number) => String(n).padStart(2, "0");
  const base = duration >= 3600 ? `${h}:${p2(m)}:${p2(s)}` : `${p2(m)}:${p2(s)}`;
  if (step >= 1) return base;
  const digits = step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return `${base}.${String(ms).padStart(3, "0").slice(0, digits)}`;
}

export function clampView(v: View, duration: number): View {
  const span = Math.min(duration, Math.max(MIN_SPAN, v.end - v.start));
  let start = Math.max(0, Math.min(v.start, duration - span));
  if (!Number.isFinite(start)) start = 0;
  return { start, end: start + span };
}

/** Zoom by `factor` (<1 zooms in) keeping time `anchor` under the cursor. */
export function zoomView(v: View, factor: number, anchor: number, duration: number): View {
  const span = v.end - v.start;
  const next = Math.min(duration, Math.max(MIN_SPAN, span * factor));
  const ratio = span > 0 ? (anchor - v.start) / span : 0.5;
  const start = anchor - ratio * next;
  return clampView({ start, end: start + next }, duration);
}

export function panView(v: View, seconds: number, duration: number): View {
  return clampView({ start: v.start + seconds, end: v.end + seconds }, duration);
}

/** Moves the view the least needed to show `t`, with a small margin. */
export function followView(v: View, t: number, duration: number): View {
  const span = v.end - v.start;
  if (t >= v.start && t <= v.end) return v;
  const start = t > v.end ? t - span * 0.1 : t - span * 0.9;
  return clampView({ start, end: start + span }, duration);
}
