const pad2 = (n: number) => String(n).padStart(2, "0");

/** 75.5 -> "00:01:15.500" */
export function formatTime(seconds: number, withMs = true): string {
  const totalMs = Math.round(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * 1000);
  const h = Math.floor(totalMs / 3_600_000);
  const m = Math.floor(totalMs / 60_000) % 60;
  const s = Math.floor(totalMs / 1000) % 60;
  const base = `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  return withMs ? `${base}.${String(totalMs % 1000).padStart(3, "0")}` : base;
}

/** Accepts "75.5", "1:15.5", "00:01:15.500". Returns null when invalid. */
export function parseTime(text: string): number | null {
  const t = text.trim();
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) return null;
  const parts = t.split(":").map(Number);
  // Minutes and seconds after the first field must be below 60.
  if (parts.slice(1).some((p) => p >= 60)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** For filenames: 75.5 -> "01m15s", 3725 -> "1h02m05s" */
export function fileSafeTime(seconds: number): string {
  const total = Math.floor(Math.max(0, seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const s = total % 60;
  return `${h ? `${h}h` : ""}${pad2(m)}m${pad2(s)}s`;
}

/** For filenames with milliseconds: 75.5 -> "01m15s500" */
export function fileSafeTimeMs(seconds: number): string {
  return `${fileSafeTime(seconds)}${String(Math.round(Math.max(0, seconds) * 1000) % 1000).padStart(3, "0")}`;
}

/** Seconds as an FFmpeg time argument, millisecond precision. */
export const ffTime = (seconds: number) => Math.max(0, seconds).toFixed(3);

export interface TimeParts {
  h: number;
  m: number;
  s: number;
  ms: number;
}

/** 75.5 -> { h: 0, m: 1, s: 15, ms: 500 } (rounded to the millisecond) */
export function splitTime(seconds: number): TimeParts {
  const total = Math.round(Math.max(0, seconds) * 1000);
  return {
    h: Math.floor(total / 3_600_000),
    m: Math.floor(total / 60_000) % 60,
    s: Math.floor(total / 1000) % 60,
    ms: total % 1000,
  };
}

export function joinTime(p: TimeParts): number {
  return (p.h * 3_600_000 + p.m * 60_000 + p.s * 1000 + p.ms) / 1000;
}

/** Rounds to the nearest millisecond (avoids 3.5000000001 drift). */
export const roundMs = (seconds: number) => Math.round(seconds * 1000) / 1000;
