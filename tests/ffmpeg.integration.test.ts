/**
 * Runs the real builders through the real FFmpeg and checks the output
 * with ffprobe. Skipped when FFmpeg is not installed.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildClipArgs, buildConcatList, buildFastJoinArgs, buildKeyframeArgs,
  buildPreciseJoinArgs, buildProbeArgs, buildProxyArgs, keyframeAtOrBefore,
} from "../src/lib/commands";
import { isDirectlyPlayable, parseProbe } from "../src/lib/media";

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
const dir = mkdtempSync(join(tmpdir(), "vt-"));
// Apostrophe and space in the name to prove argument passing is safe.
const src = join(dir, "it's a test.mkv");

const ffmpeg = (args: string[]) => execFileSync("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] }).toString();
const ffprobe = (args: string[]) => execFileSync("ffprobe", args).toString();
const duration = (f: string) => parseProbe(f, ffprobe(buildProbeArgs(f))).duration;
const r = (start: number, end: number) => ({ id: "x", start, end });

describe.skipIf(!hasFfmpeg)("FFmpeg integration", () => {
  beforeAll(() => {
    // 20 s, 30 fps, keyframe every 2 s, with audio.
    ffmpeg([
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
      "-t", "20", "-c:v", "libx264", "-g", "60", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", src,
    ]);
  });

  it("probes the source", () => {
    const info = parseProbe(src, ffprobe(buildProbeArgs(src)));
    expect(info.duration).toBeCloseTo(20, 0);
    expect(info.video?.width).toBe(640);
    expect(isDirectlyPlayable(info)).toBe(false); // MKV
  });

  it("precise clip is frame-exact and reports progress", () => {
    const out = join(dir, "precise.mp4");
    const stdout = ffmpeg(buildClipArgs(src, out, r(3.5, 7.5), "precise"));
    expect(stdout).toContain("out_time_us=");
    expect(stdout).toContain("progress=end");
    expect(duration(out)).toBeCloseTo(4, 1);
  });

  it("fast clip starts at the keyframe the app predicts", () => {
    const info = parseProbe(src, ffprobe(buildProbeArgs(src)));
    const kf = keyframeAtOrBefore(ffprobe(buildKeyframeArgs(src, 0, 3.6)), 3.5, info.startTime);
    expect(kf).toBeCloseTo(2, 1);
    const out = join(dir, "fast.mkv");
    ffmpeg(buildClipArgs(src, out, r(3.5, 7.5), "fast"));
    // Copy mode includes the frames from the keyframe: about 7.5 - 2 = 5.5 s.
    expect(duration(out)).toBeGreaterThan(5.3);
    expect(duration(out)).toBeLessThan(5.8);
  });

  it("precise join is exact", () => {
    const out = join(dir, "join-precise.mp4");
    ffmpeg(buildPreciseJoinArgs(src, out, [r(2, 6), r(12, 16)], true));
    expect(duration(out)).toBeCloseTo(8, 1);
  });

  it("fast join works through a concat list", () => {
    const list = join(dir, "list.ffconcat");
    writeFileSync(list, buildConcatList(src, [r(2, 6), r(12, 16)]));
    const out = join(dir, "join-fast.mkv");
    ffmpeg(buildFastJoinArgs(list, out));
    expect(duration(out)).toBeGreaterThan(7.9);
  });

  it("proxy is playable H.264 MP4 at the same length", () => {
    const out = join(dir, "proxy.mp4");
    ffmpeg(buildProxyArgs(src, out));
    const info = parseProbe(out, ffprobe(buildProbeArgs(out)));
    expect(isDirectlyPlayable(info)).toBe(true);
    expect(info.duration).toBeCloseTo(20, 0);
  });
}, 60_000);
