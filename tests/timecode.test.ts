import { describe, expect, it } from "vitest";
import { fileSafeTime, formatTime, parseTime } from "../src/lib/timecode";

describe("timecode", () => {
  it("formats", () => {
    expect(formatTime(75.5)).toBe("00:01:15.500");
    expect(formatTime(3725.0004)).toBe("01:02:05.000");
    expect(formatTime(-3)).toBe("00:00:00.000");
    expect(formatTime(NaN)).toBe("00:00:00.000");
    expect(formatTime(59.9996)).toBe("00:01:00.000");
  });
  it("parses all accepted forms", () => {
    expect(parseTime("75.5")).toBe(75.5);
    expect(parseTime("1:15.5")).toBe(75.5);
    expect(parseTime("00:01:15.500")).toBe(75.5);
    expect(parseTime(" 1:02:05 ")).toBe(3725);
  });
  it("rejects invalid input", () => {
    for (const bad of ["", "abc", "1:75", "1:2:3:4", "-5", "1.2.3"]) expect(parseTime(bad)).toBeNull();
  });
  it("round-trips", () => {
    for (const s of [0, 1.234, 59.999, 3600.5, 7322.125]) expect(parseTime(formatTime(s))).toBeCloseTo(s, 3);
  });
  it("makes filename-safe times", () => {
    expect(fileSafeTime(75.9)).toBe("01m15s");
    expect(fileSafeTime(3725)).toBe("1h02m05s");
  });
});
