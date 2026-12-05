import { describe, expect, it } from "vitest";
import { joinTime, splitTime } from "../src/lib/timecode";
import { clampView, followView, MIN_SPAN, tickLabel, tickStep, ticks, zoomView } from "../src/lib/timeline";

describe("splitTime / joinTime", () => {
  it("round-trips at millisecond precision", () => {
    expect(splitTime(3725.0405)).toEqual({ h: 1, m: 2, s: 5, ms: 41 });
    for (const t of [0, 0.001, 59.999, 3599.999, 7322.125]) expect(joinTime(splitTime(t))).toBeCloseTo(t, 3);
  });
});

describe("tickStep", () => {
  it("is coarse for a long video and fine when zoomed in", () => {
    expect(tickStep(3600, 800)).toBe(600);
    expect(tickStep(5, 800)).toBe(0.5);
    expect(tickStep(0.25, 800)).toBe(0.05);
    expect(tickStep(0.1, 1000, 80)).toBe(0.01);
  });
});

describe("ticks and labels", () => {
  it("lists ticks inside the view", () => {
    expect(ticks({ start: 0.95, end: 2.05 }, 0.5)).toEqual([1, 1.5, 2]);
  });
  it("shows milliseconds only when needed", () => {
    expect(tickLabel(65, 5, 120)).toBe("01:05");
    expect(tickLabel(65.25, 0.05, 120)).toBe("01:05.25");
    expect(tickLabel(65.004, 0.002, 120)).toBe("01:05.004");
    expect(tickLabel(3725, 60, 7200)).toBe("1:02:05");
  });
});

describe("view maths", () => {
  it("zooms around the anchor and respects limits", () => {
    const z = zoomView({ start: 0, end: 20 }, 0.5, 10, 20);
    expect(z).toEqual({ start: 5, end: 15 });
    const tiny = zoomView({ start: 5, end: 15 }, 0.0001, 10, 20);
    expect(tiny.end - tiny.start).toBeCloseTo(MIN_SPAN);
    expect(zoomView({ start: 5, end: 15 }, 10, 10, 20)).toEqual({ start: 0, end: 20 });
  });
  it("clamps to the video", () => {
    expect(clampView({ start: -3, end: 2 }, 20)).toEqual({ start: 0, end: 5 });
    expect(clampView({ start: 18, end: 23 }, 20)).toEqual({ start: 15, end: 20 });
  });
  it("follows the playhead only when it leaves the view", () => {
    expect(followView({ start: 0, end: 10 }, 5, 100)).toEqual({ start: 0, end: 10 });
    expect(followView({ start: 0, end: 10 }, 12, 100)).toEqual({ start: 11, end: 21 });
  });
});
