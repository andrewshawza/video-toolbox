import { describe, expect, it } from "vitest";
import { formatBytes, isDirectlyPlayable, parseProbe } from "../src/lib/media";

const probe = (container: string, vcodec: string, acodec: string) =>
  JSON.stringify({
    format: { format_name: container, duration: "20.0", start_time: "0.021", size: "2000000", bit_rate: "800000" },
    streams: [
      { index: 0, codec_type: "video", codec_name: vcodec, width: 1920, height: 1080, avg_frame_rate: "30000/1001", pix_fmt: "yuv420p", side_data_list: [{ rotation: -90 }] },
      { index: 1, codec_type: "audio", codec_name: acodec, channels: 2, sample_rate: "48000", tags: { language: "eng" } },
    ],
  });

describe("parseProbe", () => {
  it("extracts the fields the UI needs", () => {
    const m = parseProbe("/v/a.mkv", probe("matroska,webm", "h264", "aac"));
    expect(m.duration).toBe(20);
    expect(m.startTime).toBe(0.021);
    expect(m.video?.fps).toBeCloseTo(29.97, 2);
    expect(m.video?.rotation).toBe(-90);
    expect(m.audio[0].language).toBe("eng");
  });
});

describe("isDirectlyPlayable", () => {
  it("plays H.264/HEVC in MP4/MOV", () => {
    expect(isDirectlyPlayable(parseProbe("a", probe("mov,mp4,m4a,3gp,3g2,mj2", "hevc", "aac")))).toBe(true);
  });
  it("needs a proxy for MKV, VP9 or Opus", () => {
    expect(isDirectlyPlayable(parseProbe("a", probe("matroska,webm", "h264", "aac")))).toBe(false);
    expect(isDirectlyPlayable(parseProbe("a", probe("mov,mp4,m4a,3gp,3g2,mj2", "vp9", "aac")))).toBe(false);
    expect(isDirectlyPlayable(parseProbe("a", probe("mov,mp4,m4a,3gp,3g2,mj2", "h264", "opus")))).toBe(false);
  });
});

it("formats bytes", () => {
  expect(formatBytes(512)).toBe("512 B");
  expect(formatBytes(2_240_145)).toBe("2.1 MB");
});
