/**
 * Pure FFmpeg/ffprobe argument builders. No I/O here: everything returns
 * argument arrays (never shell strings), so filenames with spaces or
 * quotes are safe and every builder is unit-testable.
 */
import { ffTime, fileSafeTime } from "./timecode";
import { joinPath, splitName } from "./paths";

export type TrimMode = "fast" | "precise";

export interface Range {
  id: string;
  start: number;
  end: number;
}

/** Shared by every job: quiet stderr except errors, progress on stdout. */
export const COMMON = ["-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-progress", "pipe:1", "-nostats"];

/** Precise mode re-encodes with H.264 at near-visually-lossless quality. */
const PRECISE_ENCODE = [
  "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "192k",
  "-movflags", "+faststart",
];

/** Fast keeps the source container; precise always writes MP4. */
export function outputExtension(input: string, mode: TrimMode): string {
  if (mode === "precise") return "mp4";
  return splitName(input).ext || "mp4";
}

export function clipOutputPath(input: string, dir: string, range: Range, mode: TrimMode): string {
  const { stem } = splitName(input);
  const name = `${stem}_${fileSafeTime(range.start)}-${fileSafeTime(range.end)}.${outputExtension(input, mode)}`;
  return joinPath(dir, name);
}

export function joinedOutputPath(input: string, dir: string, mode: TrimMode): string {
  const { stem } = splitName(input);
  return joinPath(dir, `${stem}_trimmed.${outputExtension(input, mode)}`);
}

/** One clip. Fast: stream copy, starts at the keyframe at or before `start`. */
export function buildClipArgs(input: string, output: string, range: Range, mode: TrimMode): string[] {
  const seek = ["-ss", ffTime(range.start), "-i", input, "-t", ffTime(range.end - range.start)];
  if (mode === "fast") {
    // All streams except data tracks (which often fail to copy).
    return [...COMMON, ...seek, "-map", "0", "-map", "-0:d?", "-c", "copy", "-avoid_negative_ts", "make_zero", output];
  }
  return [...COMMON, ...seek, "-map", "0:v:0?", "-map", "0:a?", ...PRECISE_ENCODE, output];
}

/** Concat-demuxer list for a fast join. Single quotes in paths are escaped. */
export function buildConcatList(input: string, ranges: Range[]): string {
  const file = `file '${input.replace(/'/g, "'\\''")}'`;
  const lines = ["ffconcat version 1.0"];
  for (const r of ranges) lines.push(file, `inpoint ${ffTime(r.start)}`, `outpoint ${ffTime(r.end)}`);
  return lines.join("\n") + "\n";
}

export function buildFastJoinArgs(listPath: string, output: string): string[] {
  return [
    ...COMMON, "-f", "concat", "-safe", "0", "-i", listPath,
    "-map", "0", "-map", "-0:d?", "-c", "copy", "-avoid_negative_ts", "make_zero", output,
  ];
}

/**
 * Precise join in one pass: seek to the first range, then trim each range
 * out of split copies of the stream and concatenate. Uses the first audio
 * track only.
 */
export function buildPreciseJoinArgs(input: string, output: string, ranges: Range[], hasAudio: boolean): string[] {
  const offset = Math.min(...ranges.map((r) => r.start));
  const end = Math.max(...ranges.map((r) => r.end));
  const n = ranges.length;
  const parts: string[] = [];
  const idx = ranges.map((_, i) => i);

  parts.push(`[0:v:0]split=${n}${idx.map((i) => `[vs${i}]`).join("")}`);
  if (hasAudio) parts.push(`[0:a:0]asplit=${n}${idx.map((i) => `[as${i}]`).join("")}`);
  ranges.forEach((r, i) => {
    const s = ffTime(r.start - offset);
    const e = ffTime(r.end - offset);
    parts.push(`[vs${i}]trim=start=${s}:end=${e},setpts=PTS-STARTPTS[v${i}]`);
    if (hasAudio) parts.push(`[as${i}]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS[a${i}]`);
  });
  const inputs = idx.map((i) => (hasAudio ? `[v${i}][a${i}]` : `[v${i}]`)).join("");
  parts.push(`${inputs}concat=n=${n}:v=1:a=${hasAudio ? 1 : 0}[v]${hasAudio ? "[a]" : ""}`);

  return [
    ...COMMON, "-ss", ffTime(offset), "-i", input, "-t", ffTime(end - offset),
    "-filter_complex", parts.join(";"),
    "-map", "[v]", ...(hasAudio ? ["-map", "[a]"] : []),
    ...PRECISE_ENCODE, output,
  ];
}

/** Low-res H.264 copy for previewing formats WebKit can't play. */
export function buildProxyArgs(input: string, output: string): string[] {
  return [
    ...COMMON, "-i", input, "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", "scale=-2:'min(540,ih)'",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-g", "12", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-ac", "2",
    "-movflags", "+faststart", output,
  ];
}

export function buildProbeArgs(input: string): string[] {
  return ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters", input];
}

/** Keyframe timestamps of the first video stream in [from, to]. */
export function buildKeyframeArgs(input: string, from: number, to: number): string[] {
  return [
    "-v", "error", "-select_streams", "v:0", "-skip_frame", "nokey",
    "-show_entries", "frame=pts_time", "-read_intervals", `${ffTime(from)}%${ffTime(to)}`,
    "-of", "csv=p=0", input,
  ];
}

/**
 * Latest keyframe at or before `t` (player time). `startTime` is the
 * container start offset, which ffprobe timestamps include.
 */
export function keyframeAtOrBefore(csv: string, t: number, startTime: number): number | null {
  const times = csv
    .split("\n")
    .map((l) => parseFloat(l.split(",")[0]))
    .filter((n) => Number.isFinite(n))
    .map((n) => n - startTime);
  const before = times.filter((k) => k <= t + 0.0005);
  return before.length ? Math.max(...before) : null;
}

export function totalDuration(ranges: Range[]): number {
  return ranges.reduce((sum, r) => sum + (r.end - r.start), 0);
}
