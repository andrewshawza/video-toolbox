import type { Span } from "../../lib/builders";
import type { Job } from "../../lib/jobs";
import type { MediaInfo } from "../../lib/media";
import { joinPath, splitName } from "../../lib/paths";

export interface NewJob {
  id?: string;
  label: string;
  duration: number;
  dependsOn?: string;
  prepare: Job["prepare"];
}

/** What every tool panel gets from the app. */
export interface ToolContext {
  info: MediaInfo;
  inPoint: number | null;
  outPoint: number | null;
  time: number;
  outDir: string;
  fontPath: string | null;
  /** Optional FFmpeg filters available (drawtext, subtitles). */
  filters: string[];
  enqueue: (job: NewJob) => string;
  seek: (t: number) => void;
}

export const hasSelection = (c: ToolContext) => c.inPoint !== null && c.outPoint !== null && c.outPoint > c.inPoint;

export const selectionSpan = (c: ToolContext, use: boolean): Span | null =>
  use && hasSelection(c) ? { start: c.inPoint!, end: c.outPoint! } : null;

/** "<dir>/<stem>_<suffix>.<ext>" (made unique when the job starts). */
export const outFile = (c: ToolContext, suffix: string, ext: string) =>
  joinPath(c.outDir, `${splitName(c.info.path).stem}_${suffix}.${ext}`);

/** Containers we can stream-copy into; others become MKV. */
export const sameContainer = (c: ToolContext) => {
  const ext = splitName(c.info.path).ext;
  return ["mp4", "mov", "m4v", "mkv", "webm"].includes(ext) ? ext : "mkv";
};
