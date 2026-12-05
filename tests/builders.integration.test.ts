/** Phase 2 builders through real FFmpeg, checked with ffprobe. */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildAddSubtitleArgs, buildBurnSubtitleArgs, buildContactSheetArgs, buildConvertArgs, buildCropDetectArgs,
  buildExtractAudioArgs, buildExtractSubtitleArgs, buildFrameSeriesArgs, buildGifArgs, buildNormalizeArgs,
  buildRemoveAudioArgs, buildReplaceAudioArgs, buildSnapshotArgs, DEFAULT_CONVERT, parseCropDetect,
} from "../src/lib/builders";
import { buildProbeArgs } from "../src/lib/commands";
import { parseProbe } from "../src/lib/media";

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
// Homebrew's plain `ffmpeg` lacks these; `ffmpeg-full` has them (CI uses it).
const filters = hasFfmpeg ? spawnSync("ffmpeg", ["-hide_banner", "-filters"]).stdout.toString() : "";
const hasFilter = (name: string) => new RegExp(`^\\s*\\S+\\s+${name}\\s`, "m").test(filters);
const FONTS = ["/System/Library/Fonts/Helvetica.ttc", "/System/Library/Fonts/Supplemental/Arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"];
const font = FONTS.find((f) => existsSync(f)) ?? "";
const dir = mkdtempSync(join(tmpdir(), "vtb-"));
const src = join(dir, "src.mp4");
const ff = (args: string[]) => execFileSync("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] }).toString();
const probe = (f: string) => parseProbe(f, execFileSync("ffprobe", buildProbeArgs(f)).toString());
const dims = (f: string) => { const v = probe(f).video!; return [v.width, v.height]; };

describe.skipIf(!hasFfmpeg)("Phase 2 builders with real FFmpeg", () => {
  beforeAll(() => {
    ff(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "20",
      "-c:v", "libx264", "-g", "60", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", src]);
    writeFileSync(join(dir, "sub.srt"), "1\n00:00:01,000 --> 00:00:04,000\nHello: it's a \"test\"\n\n2\n00:00:05,000 --> 00:00:08,000\nSecond\n");
  });

  it("snapshot at full size and scaled", () => {
    ff(buildSnapshotArgs(src, join(dir, "snap.png"), 3.5, "png", null));
    ff(buildSnapshotArgs(src, join(dir, "snap.jpg"), 3.5, "jpg", 320));
    expect(dims(join(dir, "snap.png"))).toEqual([640, 360]);
    expect(dims(join(dir, "snap.jpg"))).toEqual([320, 180]);
  });

  it("frame series every 5 s over IN–OUT, capped", () => {
    const out = join(dir, "series");
    mkdirSync(out);
    ff(buildFrameSeriesArgs(src, join(out, "f_%03d.jpg"), { start: 2, end: 17 }, 5, 10, "jpg", null));
    expect(readdirSync(out).length).toBeGreaterThanOrEqual(3);
    expect(readdirSync(out).length).toBeLessThanOrEqual(4);
  });

  it.skipIf(!hasFilter("drawtext"))("contact sheet: grid size and header", () => {
    const header = join(dir, "header.txt");
    writeFileSync(header, "it's: 100% src.mp4\n00:00:20 · 640×360");
    const out = join(dir, "sheet.jpg");
    ff(buildContactSheetArgs(src, out, null, 20, { cols: 3, rows: 2, tileWidth: 200, timestamps: true, headerFile: header, fontFile: font, background: "16171a", format: "jpg" }));
    const [w, h] = dims(out);
    expect(w).toBe(3 * 200 + 4 * 4); // tiles + padding and margins
    expect(h).toBeGreaterThan(2 * 113);
  });

  it("convert: crop, rotate, resize, fps, 2× speed, fades, normalise", () => {
    const out = join(dir, "conv.mp4");
    const o = { ...DEFAULT_CONVERT, span: { start: 2, end: 12 }, crop: { x: 0, y: 0, w: 480, h: 360 }, rotate: 90 as const,
      resize: { mode: "height" as const, height: 320 }, fps: 24, speed: 2, fadeIn: 0.5, fadeOut: 0.5, audio: "normalize" as const };
    for (const a of buildConvertArgs(src, out, o, 20, true, join(dir, "pl"))) ff(a);
    const info = probe(out);
    expect([info.video!.width, info.video!.height]).toEqual([240, 320]);
    expect(info.video!.fps).toBeCloseTo(24, 0);
    expect(info.duration).toBeCloseTo(5, 0);
    expect(info.audio).toHaveLength(1);
  });

  it("convert: vertical letterbox, HEVC tagged for Apple", () => {
    const out = join(dir, "vert.mp4");
    const o = { ...DEFAULT_CONVERT, span: { start: 0, end: 2 }, resize: { mode: "box" as const, width: 360, height: 640, fit: "pad" as const }, format: "mp4-hevc" as const, quality: "small" as const };
    for (const a of buildConvertArgs(src, out, o, 20, true, join(dir, "pl"))) ff(a);
    expect(dims(out)).toEqual([360, 640]);
    expect(probe(out).video!.codec).toBe("hevc");
  });

  it("convert: two-pass lands near the target size", () => {
    const out = join(dir, "target.mp4");
    const args = buildConvertArgs(src, out, { ...DEFAULT_CONVERT, targetMB: 1 }, 20, true, join(dir, "pass"));
    expect(args).toHaveLength(2);
    args.forEach(ff);
    const mb = statSync(out).size / (1024 * 1024);
    expect(mb).toBeGreaterThan(0.6);
    expect(mb).toBeLessThan(1.15);
  });

  it("convert: ProRes MOV and VP9 WebM", () => {
    for (const [format, ext] of [["mov-prores", "mov"], ["webm-vp9", "webm"]] as const) {
      const out = join(dir, `fmt.${ext}`);
      for (const a of buildConvertArgs(src, out, { ...DEFAULT_CONVERT, span: { start: 0, end: 1 }, format, quality: "small" }, 20, true, join(dir, "pl"))) ff(a);
      expect(probe(out).video!.codec).toBe(format === "mov-prores" ? "prores" : "vp9");
    }
  });

  it("crop detect finds letterbox bars", () => {
    const boxed = join(dir, "boxed.mp4");
    ff(["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-t", "12", "-vf", "pad=640:480:0:60:black", "-c:v", "libx264", "-preset", "ultrafast", boxed]);
    const r = spawnSync("ffmpeg", buildCropDetectArgs(boxed, 12));
    expect(parseCropDetect(r.stderr.toString())).toEqual({ w: 640, h: 360, x: 0, y: 60 });
  });

  it("audio: extract, remove, replace, mix, normalise", () => {
    ff(buildExtractAudioArgs(src, join(dir, "a.mp3"), { start: 0, end: 5 }, "mp3", 192));
    expect(probe(join(dir, "a.mp3")).audio[0].codec).toBe("mp3");
    expect(probe(join(dir, "a.mp3")).duration).toBeCloseTo(5, 0);
    ff(buildRemoveAudioArgs(src, join(dir, "noaudio.mp4")));
    expect(probe(join(dir, "noaudio.mp4")).audio).toHaveLength(0);
    ff(buildReplaceAudioArgs(join(dir, "noaudio.mp4"), join(dir, "a.mp3"), join(dir, "replaced.mp4"), "replace", false, 20));
    expect(probe(join(dir, "replaced.mp4")).duration).toBeCloseTo(20, 0); // keeps the video's length
    expect(probe(join(dir, "replaced.mp4")).audio[0].codec).toBe("aac");
    ff(buildReplaceAudioArgs(src, join(dir, "a.mp3"), join(dir, "mixed.mp4"), "mix", true, 20));
    expect(probe(join(dir, "mixed.mp4")).duration).toBeCloseTo(20, 0);
    ff(buildNormalizeArgs(src, join(dir, "norm.mp4"), -14));
    expect(probe(join(dir, "norm.mp4")).video!.codec).toBe("h264");
  });

  it("subtitles: add soft (MP4 + MKV), extract", () => {
    const sub = join(dir, "sub.srt");
    ff(buildAddSubtitleArgs(src, sub, join(dir, "soft.mp4"), "mp4", "eng", 0));
    expect(probe(join(dir, "soft.mp4")).subtitles).toEqual([{ index: 2, codec: "mov_text", language: "eng" }]);
    ff(buildAddSubtitleArgs(src, sub, join(dir, "soft.mkv"), "mkv", "nld", 0));
    expect(probe(join(dir, "soft.mkv")).subtitles[0].codec).toBe("subrip");
    ff(buildExtractSubtitleArgs(join(dir, "soft.mp4"), 0, join(dir, "out.srt"), "srt"));
    expect(statSync(join(dir, "out.srt")).size).toBeGreaterThan(20);
  });

  it.skipIf(!hasFilter("subtitles"))("subtitles: burn in", () => {
    const sub = join(dir, "sub.srt");
    ff(buildBurnSubtitleArgs(src, sub, join(dir, "burn.mp4"), { size: "medium", colour: "yellow", position: "bottom", box: false }, true));
    expect(probe(join(dir, "burn.mp4")).duration).toBeCloseTo(20, 0);
  });

  it("GIF from a range", () => {
    const out = join(dir, "clip.gif");
    ff(buildGifArgs(src, out, { start: 2, end: 5 }, 12, 320));
    expect(dims(out)).toEqual([320, 180]);
  });
}, 180_000);
