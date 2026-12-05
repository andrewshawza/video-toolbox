import { describe, expect, it } from "vitest";
import {
  atempoChain, buildConvertArgs, DEFAULT_CONVERT, forceStyle, invertSpan, parseCropDetect, sheetTimes,
  splitEvery, splitInto, targetVideoKbps, videoFilters,
} from "../src/lib/builders";

describe("atempoChain", () => {
  it("keeps each step within 0.5..2", () => {
    expect(atempoChain(1)).toEqual([]);
    expect(atempoChain(2)).toEqual(["atempo=2"]);
    expect(atempoChain(4)).toEqual(["atempo=2", "atempo=2"]);
    expect(atempoChain(0.25)).toEqual(["atempo=0.5", "atempo=0.5"]);
    expect(atempoChain(3)).toEqual(["atempo=2", "atempo=1.5"]);
  });
});

describe("videoFilters", () => {
  it("orders crop, rotate, scale, speed, fps, fades", () => {
    const f = videoFilters({ ...DEFAULT_CONVERT, crop: { x: 0, y: 10, w: 100, h: 50 }, rotate: 90, resize: { mode: "height", height: 720 }, speed: 2, fps: 30, fadeIn: 1, fadeOut: 2 }, 10);
    expect(f).toEqual(["crop=100:50:0:10", "transpose=1", "scale=-2:720", "setpts=PTS/2", "fps=30", "fade=t=in:st=0:d=1", "fade=t=out:st=8.000:d=2", "format=yuv420p"]);
  });
  it("letterboxes into a box", () => {
    const f = videoFilters({ ...DEFAULT_CONVERT, resize: { mode: "box", width: 1080, height: 1920, fit: "pad" } }, 10);
    expect(f[0]).toContain("pad=1080:1920");
  });
});

describe("buildConvertArgs", () => {
  it("one pass normally, two for a target size", () => {
    expect(buildConvertArgs("/a.mp4", "/o.mp4", DEFAULT_CONVERT, 20, true, "/log")).toHaveLength(1);
    const two = buildConvertArgs("/a.mp4", "/o.mp4", { ...DEFAULT_CONVERT, targetMB: 5 }, 20, true, "/log");
    expect(two).toHaveLength(2);
    expect(two[0].slice(-3)).toEqual(["-f", "null", "-"]);
    expect(two[1].at(-1)).toBe("/o.mp4");
  });
  it("trims with input options so speed applies afterwards", () => {
    const [a] = buildConvertArgs("/a.mp4", "/o.mp4", { ...DEFAULT_CONVERT, span: { start: 2, end: 6 } }, 20, true, "/log");
    expect(a.indexOf("-t")).toBeLessThan(a.indexOf("-i"));
  });
  it("drops audio when asked or when there is none", () => {
    expect(buildConvertArgs("/a.mp4", "/o.mp4", { ...DEFAULT_CONVERT, audio: "remove" }, 20, true, "/l")[0]).toContain("-an");
    expect(buildConvertArgs("/a.mp4", "/o.mp4", DEFAULT_CONVERT, 20, false, "/l")[0]).toContain("-an");
  });
});

describe("helpers", () => {
  it("targetVideoKbps leaves room for audio and overhead", () => {
    expect(targetVideoKbps(10, 80, 160)).toBe(Math.floor((10 * 8192) / 80 * 0.97 - 160));
    expect(targetVideoKbps(0.01, 1000, 160)).toBe(50);
  });
  it("sheetTimes picks the middle of equal slices", () => {
    expect(sheetTimes(null, 20, 4)).toEqual([2.5, 7.5, 12.5, 17.5]);
    expect(sheetTimes({ start: 10, end: 14 }, 20, 2)).toEqual([11, 13]);
  });
  it("parses the last cropdetect line", () => {
    expect(parseCropDetect("x crop=100:50:0:0 y crop=1080:608:0:656\n")).toEqual({ w: 1080, h: 608, x: 0, y: 656 });
    expect(parseCropDetect("nothing")).toBeNull();
  });
  it("force_style switches alignment and box", () => {
    expect(forceStyle({ size: "medium", colour: "white", position: "top", box: true })).toContain("Alignment=8");
    expect(forceStyle({ size: "medium", colour: "white", position: "top", box: true })).toContain("BorderStyle=3");
  });
  it("quick ranges", () => {
    expect(splitEvery(25, 10)).toEqual([{ start: 0, end: 10 }, { start: 10, end: 20 }, { start: 20, end: 25 }]);
    expect(splitInto(9, 3).map((s) => s.end)).toEqual([3, 6, 9]);
    expect(invertSpan(20, { start: 5, end: 8 })).toEqual([{ start: 0, end: 5 }, { start: 8, end: 20 }]);
    expect(invertSpan(20, { start: 0, end: 8 })).toEqual([{ start: 8, end: 20 }]);
  });
});
