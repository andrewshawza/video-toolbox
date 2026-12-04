import { describe, expect, it } from "vitest";
import {
  buildClipArgs, buildConcatList, buildPreciseJoinArgs, clipOutputPath,
  joinedOutputPath, keyframeAtOrBefore, outputExtension,
} from "../src/lib/commands";

const r = (start: number, end: number) => ({ id: "x", start, end });

describe("output naming", () => {
  it("keeps container in fast mode, mp4 in precise", () => {
    expect(outputExtension("/v/a.MKV", "fast")).toBe("mkv");
    expect(outputExtension("/v/a.mkv", "precise")).toBe("mp4");
    expect(outputExtension("/v/noext", "fast")).toBe("mp4");
  });
  it("builds clip and joined names", () => {
    expect(clipOutputPath("/v/Holiday 2026.mov", "/out", r(12.4, 75), "fast")).toBe("/out/Holiday 2026_00m12s-01m15s.mov");
    expect(joinedOutputPath("/v/a.mkv", "/out/", "precise")).toBe("/out/a_trimmed.mp4");
  });
});

describe("buildClipArgs", () => {
  it("fast: input seek, duration, stream copy", () => {
    const a = buildClipArgs("/v/a b.mp4", "/o.mp4", r(3.5, 7.5), "fast");
    expect(a.slice(a.indexOf("-ss"), a.indexOf("-ss") + 6)).toEqual(["-ss", "3.500", "-i", "/v/a b.mp4", "-t", "4.000"]);
    expect(a).toContain("copy");
    expect(a.at(-1)).toBe("/o.mp4");
  });
  it("precise: re-encodes", () => {
    const a = buildClipArgs("/v/a.mp4", "/o.mp4", r(0, 1), "precise");
    expect(a).toContain("libx264");
    expect(a).not.toContain("copy");
  });
  it("always reports progress on stdout", () => {
    const a = buildClipArgs("/v/a.mp4", "/o.mp4", r(0, 1), "fast");
    expect(a.join(" ")).toContain("-progress pipe:1");
  });
});

describe("buildConcatList", () => {
  it("escapes single quotes", () => {
    const list = buildConcatList("/v/it's.mp4", [r(1, 2), r(5, 6)]);
    expect(list).toBe(
      "ffconcat version 1.0\nfile '/v/it'\\''s.mp4'\ninpoint 1.000\noutpoint 2.000\nfile '/v/it'\\''s.mp4'\ninpoint 5.000\noutpoint 6.000\n",
    );
  });
});

describe("buildPreciseJoinArgs", () => {
  it("seeks to the first range and offsets trims", () => {
    const a = buildPreciseJoinArgs("/v/a.mp4", "/o.mp4", [r(2, 6), r(12, 16)], true);
    expect(a.slice(a.indexOf("-ss"), a.indexOf("-ss") + 2)).toEqual(["-ss", "2.000"]);
    expect(a[a.indexOf("-t") + 1]).toBe("14.000");
    const graph = a[a.indexOf("-filter_complex") + 1];
    expect(graph).toContain("trim=start=10.000:end=14.000");
    expect(graph).toContain("concat=n=2:v=1:a=1[v][a]");
  });
  it("handles no audio", () => {
    const a = buildPreciseJoinArgs("/v/a.mp4", "/o.mp4", [r(0, 1), r(2, 3)], false);
    const graph = a[a.indexOf("-filter_complex") + 1];
    expect(graph).not.toContain("asplit");
    expect(graph).toContain("concat=n=2:v=1:a=0[v]");
    expect(a).not.toContain("[a]");
  });
});

describe("keyframeAtOrBefore", () => {
  it("subtracts container start time and picks the latest at or before t", () => {
    expect(keyframeAtOrBefore("0.021000\n2.021000\n4.021000\n", 3.5, 0.021)).toBeCloseTo(2);
    expect(keyframeAtOrBefore("2.000000\n", 2, 0)).toBe(2);
    expect(keyframeAtOrBefore("", 2, 0)).toBeNull();
  });
});

import { eta, type Job } from "../src/lib/jobs";
describe("eta", () => {
  const job = (p: Partial<Job>): Job => ({ id: "j", kind: "export", label: "", duration: 10, progress: 0.5, status: "running", startedAt: 1_000, prepare: async () => ({ args: [], output: "" }), ...p });
  it("estimates remaining time from progress", () => expect(eta(job({}), 11_000)).toBeCloseTo(10));
  it("never goes negative with a stale clock", () => expect(eta(job({ startedAt: 5_000 }), 4_000)).toBeNull());
});
