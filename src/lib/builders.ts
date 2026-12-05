/**
 * Pure FFmpeg argument builders for the Phase 2 tools. Same rules as
 * commands.ts: argument arrays only, no I/O, unit-testable.
 */
import { COMMON } from "./commands";
import { ffTime, formatTime } from "./timecode";

/** A part of the source, in player seconds. null means the whole video. */
export interface Span {
  start: number;
  end: number;
}

export const spanDuration = (span: Span | null, duration: number) => (span ? span.end - span.start : duration);

/** Input seek. `-t` before `-i` limits what is read, so later filters
 *  (speed, fps) apply to the trimmed part only. */
const input = (path: string, span: Span | null) =>
  span ? ["-ss", ffTime(span.start), "-t", ffTime(span.end - span.start), "-i", path] : ["-i", path];

// ---------------------------------------------------------------------------
// Screenshots
// ---------------------------------------------------------------------------

export type ImageFormat = "png" | "jpg" | "webp";

const imageQuality = (f: ImageFormat) => (f === "jpg" ? ["-q:v", "2"] : f === "webp" ? ["-quality", "90"] : []);
const widthFilter = (width: number | null) => (width ? [`scale=${width}:-2`] : []);

export function buildSnapshotArgs(src: string, output: string, t: number, format: ImageFormat, width: number | null): string[] {
  const vf = widthFilter(width);
  return [...COMMON, "-ss", ffTime(t), "-i", src, "-frames:v", "1", ...(vf.length ? ["-vf", vf.join(",")] : []), ...imageQuality(format), output];
}

/** A series of frames: one every `every` seconds, at most `max` images. */
export function buildFrameSeriesArgs(
  src: string, pattern: string, span: Span | null, every: number, max: number, format: ImageFormat, width: number | null,
): string[] {
  const vf = [`fps=${(1 / every).toFixed(6)}`, ...widthFilter(width)];
  return [...COMMON, ...input(src, span), "-vf", vf.join(","), "-frames:v", String(max), ...imageQuality(format), pattern];
}

// ---------------------------------------------------------------------------
// Contact sheet
// ---------------------------------------------------------------------------

export interface SheetOptions {
  cols: number;
  rows: number;
  tileWidth: number;
  timestamps: boolean;
  /** Path to a text file with the header lines, or null for no header. */
  headerFile: string | null;
  fontFile: string;
  background: string; // hex without #, e.g. "16171a"
  format: "jpg" | "png";
}

/** Times of the frames on the sheet: the middle of N equal slices. */
export function sheetTimes(span: Span | null, duration: number, n: number): number[] {
  const start = span?.start ?? 0;
  const len = spanDuration(span, duration);
  return Array.from({ length: n }, (_, k) => start + (len * (k + 0.5)) / n);
}

/** drawtext text value with FFmpeg's colon escape. */
const dtText = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "").replace(/:/g, "\\:");

/**
 * One input per tile, each seeked to its time and limited to one frame,
 * so a 2-hour film is as quick as a 2-minute clip. Tiles are labelled,
 * concatenated, tiled into a grid, and an optional header is added on top.
 */
export function buildContactSheetArgs(src: string, output: string, span: Span | null, duration: number, o: SheetOptions): string[] {
  const n = o.cols * o.rows;
  const times = sheetTimes(span, duration, n);
  const bg = `0x${o.background}`;
  const light = parseInt(o.background.slice(0, 2), 16) > 128;
  const fg = light ? "black" : "white";
  const tsSize = Math.max(11, Math.round(o.tileWidth / 18));
  const args: string[] = [...COMMON];
  const graph: string[] = [];
  times.forEach((t, i) => {
    args.push("-ss", ffTime(t), "-i", src);
    let chain = `[${i}:v:0]trim=end_frame=1,setpts=PTS-STARTPTS,scale=${o.tileWidth}:-2,setsar=1`;
    if (o.timestamps) {
      chain +=
        `,drawtext=fontfile=${o.fontFile}:text='${dtText(formatTime(t, false))}':fontsize=${tsSize}` +
        `:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=4:x=w-tw-6:y=h-th-6`;
    }
    graph.push(`${chain}[t${i}]`);
  });
  const pad = Math.max(4, Math.round(o.tileWidth / 50));
  let tail = `${times.map((_, i) => `[t${i}]`).join("")}concat=n=${n}:v=1:a=0,tile=${o.cols}x${o.rows}:padding=${pad}:margin=${pad}:color=${bg}`;
  if (o.headerFile) {
    const fs = Math.round(Math.max(14, Math.min(30, (o.cols * o.tileWidth) / 55)));
    const h = Math.round(fs * 2 + fs * 0.5 + pad * 3);
    tail +=
      `,pad=iw:ih+${h}:0:${h}:color=${bg}` +
      `,drawtext=fontfile=${o.fontFile}:expansion=none:textfile=${o.headerFile}:fontsize=${fs}:fontcolor=${fg}` +
      `:line_spacing=${Math.round(fs * 0.5)}:x=${pad * 2}:y=${pad * 2}`;
  }
  graph.push(`${tail}[out]`);
  return [...args, "-filter_complex", graph.join(";"), "-map", "[out]", "-frames:v", "1", ...(o.format === "jpg" ? ["-q:v", "3"] : []), output];
}

// ---------------------------------------------------------------------------
// Convert: resize, format, fps, rotate, crop, speed, fades, audio, size
// ---------------------------------------------------------------------------

export type Resize =
  | { mode: "original" }
  | { mode: "height"; height: number }
  | { mode: "box"; width: number; height: number; fit: "pad" | "crop" | "stretch" };

export type VideoFormat = "mp4-h264" | "mp4-hevc" | "mov-prores" | "webm-vp9";
export type Quality = "high" | "medium" | "small";

export interface ConvertOptions {
  span: Span | null;
  resize: Resize;
  fps: number | null;
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  crop: { x: number; y: number; w: number; h: number } | null;
  speed: number;
  fadeIn: number;
  fadeOut: number;
  audio: "keep" | "remove" | "normalize";
  volumeDb: number;
  format: VideoFormat;
  quality: Quality;
  /** Two-pass encode to roughly this many MB. Not for ProRes. */
  targetMB: number | null;
}

export const DEFAULT_CONVERT: ConvertOptions = {
  span: null, resize: { mode: "original" }, fps: null, rotate: 0, flipH: false, flipV: false, crop: null,
  speed: 1, fadeIn: 0, fadeOut: 0, audio: "keep", volumeDb: 0, format: "mp4-h264", quality: "high", targetMB: null,
};

export const FORMAT_EXT: Record<VideoFormat, string> = {
  "mp4-h264": "mp4", "mp4-hevc": "mp4", "mov-prores": "mov", "webm-vp9": "webm",
};

/** Splits a speed factor into atempo steps, each within 0.5..2. */
export function atempoChain(speed: number): string[] {
  const out: string[] = [];
  let f = speed;
  while (f > 2) { out.push("atempo=2"); f /= 2; }
  while (f < 0.5) { out.push("atempo=0.5"); f /= 0.5; }
  if (Math.abs(f - 1) > 1e-6) out.push(`atempo=${+f.toFixed(6)}`);
  return out;
}

export function convertOutDuration(o: ConvertOptions, duration: number): number {
  return spanDuration(o.span, duration) / o.speed;
}

export function videoFilters(o: ConvertOptions, outDur: number): string[] {
  const f: string[] = [];
  if (o.crop) f.push(`crop=${o.crop.w}:${o.crop.h}:${o.crop.x}:${o.crop.y}`);
  if (o.rotate === 90) f.push("transpose=1");
  if (o.rotate === 180) f.push("transpose=1,transpose=1");
  if (o.rotate === 270) f.push("transpose=2");
  if (o.flipH) f.push("hflip");
  if (o.flipV) f.push("vflip");
  const r = o.resize;
  if (r.mode === "height") f.push(`scale=-2:${r.height}`);
  if (r.mode === "box") {
    if (r.fit === "pad") f.push(`scale=${r.width}:${r.height}:force_original_aspect_ratio=decrease,pad=${r.width}:${r.height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`);
    if (r.fit === "crop") f.push(`scale=${r.width}:${r.height}:force_original_aspect_ratio=increase,crop=${r.width}:${r.height},setsar=1`);
    if (r.fit === "stretch") f.push(`scale=${r.width}:${r.height},setsar=1`);
  }
  if (o.speed !== 1) f.push(`setpts=PTS/${o.speed}`);
  if (o.fps) f.push(`fps=${o.fps}`); // after speed, so the chosen rate is the output rate
  if (o.fadeIn > 0) f.push(`fade=t=in:st=0:d=${o.fadeIn}`);
  if (o.fadeOut > 0) f.push(`fade=t=out:st=${ffTime(Math.max(0, outDur - o.fadeOut))}:d=${o.fadeOut}`);
  f.push(o.format === "mov-prores" ? "format=yuv422p10le" : "format=yuv420p");
  return f;
}

export function audioFilters(o: ConvertOptions, outDur: number): string[] {
  const f = atempoChain(o.speed);
  if (o.fadeIn > 0) f.push(`afade=t=in:st=0:d=${o.fadeIn}`);
  if (o.fadeOut > 0) f.push(`afade=t=out:st=${ffTime(Math.max(0, outDur - o.fadeOut))}:d=${o.fadeOut}`);
  if (o.volumeDb) f.push(`volume=${o.volumeDb}dB`);
  if (o.audio === "normalize") f.push("loudnorm=I=-14:TP=-1.5:LRA=11");
  return f;
}

const CRF: Record<VideoFormat, Record<Quality, string>> = {
  "mp4-h264": { high: "18", medium: "23", small: "28" },
  "mp4-hevc": { high: "20", medium: "26", small: "30" },
  "mov-prores": { high: "3", medium: "2", small: "0" }, // ProRes profile: HQ / 422 / Proxy
  "webm-vp9": { high: "28", medium: "33", small: "40" },
};

function audioCodec(format: VideoFormat, quality: Quality): string[] {
  if (format === "mov-prores") return ["-c:a", "pcm_s16le"];
  const kbps = { high: "192k", medium: "160k", small: "128k" }[quality];
  return format === "webm-vp9" ? ["-c:a", "libopus", "-b:a", kbps] : ["-c:a", "aac", "-b:a", kbps];
}

/** Video kbps for a target size, leaving room for audio. */
export function targetVideoKbps(targetMB: number, outDur: number, audioKbps: number): number {
  const totalKbps = (targetMB * 8 * 1024) / Math.max(0.1, outDur);
  return Math.max(50, Math.floor(totalKbps * 0.97 - audioKbps)); // 3% container overhead
}

/**
 * Returns one argument list per FFmpeg run: one normally, two for a
 * target size (pass 1 writes only `passlog`, pass 2 writes `output`).
 */
export function buildConvertArgs(src: string, output: string, o: ConvertOptions, duration: number, hasAudio: boolean, passlog: string): string[][] {
  const outDur = convertOutDuration(o, duration);
  const vf = videoFilters(o, outDur).join(",");
  const keepAudio = hasAudio && o.audio !== "remove";
  const af = keepAudio ? audioFilters(o, outDur) : [];
  const maps = ["-map", "0:v:0", ...(keepAudio ? ["-map", "0:a:0"] : [])];
  const audio = keepAudio ? [...(af.length ? ["-af", af.join(",")] : []), ...audioCodec(o.format, o.quality)] : ["-an"];
  const head = [...COMMON, ...input(src, o.span), ...maps, "-vf", vf];
  const tail = o.format === "webm-vp9" ? [] : ["-movflags", "+faststart"];
  const q = CRF[o.format][o.quality];

  if (o.targetMB && o.format !== "mov-prores") {
    const kbps = targetVideoKbps(o.targetMB, outDur, keepAudio ? 160 : 0);
    const enc = (pass: 1 | 2): string[] => {
      if (o.format === "mp4-h264") return ["-c:v", "libx264", "-preset", "medium", "-b:v", `${kbps}k`, "-pass", String(pass), "-passlogfile", passlog];
      if (o.format === "mp4-hevc") return ["-c:v", "libx265", "-b:v", `${kbps}k`, "-tag:v", "hvc1", "-x265-params", `log-level=error:pass=${pass}:stats=${passlog}.x265`];
      return ["-c:v", "libvpx-vp9", "-b:v", `${kbps}k`, "-row-mt", "1", "-deadline", "good", "-cpu-used", pass === 1 ? "4" : "2", "-pass", String(pass), "-passlogfile", passlog];
    };
    const p1 = [...COMMON, ...input(src, o.span), "-map", "0:v:0", "-vf", vf, ...enc(1), "-an", "-f", "null", "-"];
    const audio2 = keepAudio ? [...(af.length ? ["-af", af.join(",")] : []), ...(o.format === "webm-vp9" ? ["-c:a", "libopus", "-b:a", "160k"] : ["-c:a", "aac", "-b:a", "160k"])] : ["-an"];
    return [p1, [...head, ...enc(2), ...audio2, ...tail, output]];
  }

  const enc =
    o.format === "mp4-h264" ? ["-c:v", "libx264", "-preset", "medium", "-crf", q]
    : o.format === "mp4-hevc" ? ["-c:v", "libx265", "-crf", q, "-tag:v", "hvc1", "-x265-params", "log-level=error"]
    : o.format === "mov-prores" ? ["-c:v", "prores_ks", "-profile:v", q]
    : ["-c:v", "libvpx-vp9", "-crf", q, "-b:v", "0", "-row-mt", "1", "-deadline", "good", "-cpu-used", "2"];
  return [[...head, ...enc, ...audio, ...tail, output]];
}

/** Samples 10 s from the middle with cropdetect. */
export function buildCropDetectArgs(src: string, duration: number): string[] {
  const at = Math.max(0, duration / 2 - 5);
  return ["-hide_banner", "-nostdin", "-ss", ffTime(at), "-t", "10", "-i", src, "-vf", "cropdetect=limit=24:round=2:reset=0", "-f", "null", "-"];
}

/** Last crop=W:H:X:Y reported by cropdetect. */
export function parseCropDetect(stderr: string): { x: number; y: number; w: number; h: number } | null {
  const all = [...stderr.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)];
  const m = all.at(-1);
  return m ? { w: +m[1], h: +m[2], x: +m[3], y: +m[4] } : null;
}

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------

export type AudioFormat = "mp3" | "m4a" | "wav" | "flac";

export function buildExtractAudioArgs(src: string, output: string, span: Span | null, format: AudioFormat, kbps: number): string[] {
  const codec =
    format === "mp3" ? ["-c:a", "libmp3lame", "-b:a", `${kbps}k`]
    : format === "m4a" ? ["-c:a", "aac", "-b:a", `${kbps}k`]
    : format === "wav" ? ["-c:a", "pcm_s16le"]
    : ["-c:a", "flac"];
  return [...COMMON, ...input(src, span), "-map", "0:a:0", "-vn", ...codec, output];
}

export function buildRemoveAudioArgs(src: string, output: string): string[] {
  return [...COMMON, "-i", src, "-map", "0", "-map", "-0:a", "-map", "-0:d?", "-c", "copy", output];
}

const audioCodecFor = (output: string) => (output.toLowerCase().endsWith(".webm") ? ["-c:a", "libopus", "-b:a", "160k"] : ["-c:a", "aac", "-b:a", "192k"]);

/**
 * Replace the soundtrack with another file, or mix it in under the
 * original. The output is always the video's length: shorter audio ends
 * early (silence after), longer audio is cut.
 */
export function buildReplaceAudioArgs(src: string, audio: string, output: string, mode: "replace" | "mix", srcHasAudio: boolean, videoDuration: number): string[] {
  const common = [...COMMON, "-i", src, "-i", audio, "-t", ffTime(videoDuration)];
  if (mode === "mix" && srcHasAudio) {
    return [...common, "-filter_complex", "[0:a:0][1:a:0]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]",
      "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", ...audioCodecFor(output), output];
  }
  return [...common, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", ...audioCodecFor(output), output];
}

export function buildNormalizeArgs(src: string, output: string, lufs: number): string[] {
  return [...COMMON, "-i", src, "-map", "0:v?", "-map", "0:a:0", "-map", "0:s?", "-c:v", "copy", "-c:s", "copy",
    "-af", `loudnorm=I=${lufs}:TP=-1.5:LRA=11`, "-ar", "48000", ...audioCodecFor(output), output];
}

// ---------------------------------------------------------------------------
// Subtitles
// ---------------------------------------------------------------------------

const SUB_CODEC: Record<string, string> = { mp4: "mov_text", mov: "mov_text", m4v: "mov_text", mkv: "srt", webm: "webvtt" };

/** Containers that can hold soft subtitles; others are written as MKV. */
export function subtitleContainer(ext: string): string {
  return SUB_CODEC[ext] ? ext : "mkv";
}

export function buildAddSubtitleArgs(src: string, subs: string, output: string, ext: string, language: string, existingSubs: number): string[] {
  const subExt = subs.toLowerCase().split(".").pop();
  const codec = ext === "mkv" && subExt === "ass" ? "ass" : SUB_CODEC[subtitleContainer(ext)];
  return [...COMMON, "-i", src, "-i", subs, "-map", "0", "-map", "-0:d?", "-map", "1:0", "-c", "copy", "-c:s", codec,
    `-metadata:s:s:${existingSubs}`, `language=${language}`, `-disposition:s:${existingSubs}`, "default", output];
}

export interface BurnStyle {
  size: "small" | "medium" | "large";
  colour: "white" | "yellow";
  position: "bottom" | "top";
  box: boolean;
}

/** libass force_style. Colours are &HAABBGGRR. Sizes are relative to a 288-line script, so they scale with the video. */
export function forceStyle(s: BurnStyle): string {
  const size = { small: 14, medium: 18, large: 24 }[s.size];
  const colour = s.colour === "yellow" ? "&H0000FFFF" : "&H00FFFFFF";
  return [
    `FontSize=${size}`, `PrimaryColour=${colour}`, "OutlineColour=&H00000000", "BackColour=&H80000000",
    `BorderStyle=${s.box ? 3 : 1}`, `Outline=${s.box ? 1 : 1.5}`, "Shadow=0",
    `Alignment=${s.position === "top" ? 8 : 2}`, "MarginV=18",
  ].join(",");
}

/** `subs` must be a path without quotes or colons (copy_to_temp makes one). */
export function buildBurnSubtitleArgs(src: string, subs: string, output: string, style: BurnStyle, hasAudio: boolean): string[] {
  return [...COMMON, "-i", src, "-map", "0:v:0", ...(hasAudio ? ["-map", "0:a:0"] : []),
    "-vf", `subtitles=filename='${subs}':force_style='${forceStyle(style)}',format=yuv420p`,
    "-c:v", "libx264", "-preset", "medium", "-crf", "18", ...(hasAudio ? ["-c:a", "aac", "-b:a", "192k"] : []),
    "-movflags", "+faststart", output];
}

export type SubFormat = "srt" | "ass" | "vtt";

/** Text subtitle codecs that can be converted; image ones (PGS, DVD) can't. */
export const TEXT_SUB_CODECS = ["subrip", "srt", "ass", "ssa", "mov_text", "webvtt", "text"];

export function buildExtractSubtitleArgs(src: string, trackIndex: number, output: string, format: SubFormat): string[] {
  const codec = { srt: "srt", ass: "ass", vtt: "webvtt" }[format];
  return [...COMMON, "-i", src, "-map", `0:s:${trackIndex}`, "-c:s", codec, output];
}

// ---------------------------------------------------------------------------
// GIF
// ---------------------------------------------------------------------------

export function buildGifArgs(src: string, output: string, span: Span | null, fps: number, width: number): string[] {
  return [...COMMON, ...input(src, span), "-filter_complex",
    `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5`,
    "-loop", "0", output];
}

// ---------------------------------------------------------------------------
// Quick ranges for the Trim tab
// ---------------------------------------------------------------------------

export function splitEvery(duration: number, seconds: number): Span[] {
  const out: Span[] = [];
  for (let s = 0; s < duration - 0.001 && out.length < 1000; s += seconds) out.push({ start: s, end: Math.min(duration, s + seconds) });
  return out;
}

export function splitInto(duration: number, parts: number): Span[] {
  return Array.from({ length: parts }, (_, i) => ({ start: (duration * i) / parts, end: (duration * (i + 1)) / parts }));
}

/** Everything except IN–OUT: the parts to keep when cutting a section out. */
export function invertSpan(duration: number, cut: Span): Span[] {
  return [
    { start: 0, end: cut.start },
    { start: cut.end, end: duration },
  ].filter((s) => s.end - s.start > 0.01);
}
