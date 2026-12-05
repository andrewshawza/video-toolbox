import { useState } from "react";
import { invertSpan, splitEvery, splitInto, type Span } from "../lib/builders";
import type { Range, TrimMode } from "../lib/commands";
import { totalDuration } from "../lib/commands";
import type { Chapter } from "../lib/media";
import { formatTime } from "../lib/timecode";
import { TimeBlocks } from "./TimeBlocks";

export interface ClipRange extends Range {
  /** Fast mode only: where the cut will really start (keyframe), if known. */
  keyframe?: number | null;
}

interface Props {
  duration: number;
  fps: number;
  time: number;
  inPoint: number | null;
  outPoint: number | null;
  setIn: (t: number | null) => void;
  setOut: (t: number | null) => void;
  pendingKeyframe: number | null;
  ranges: ClipRange[];
  addRange: () => void;
  updateRange: (id: string, patch: Partial<Range>) => void;
  removeRange: (id: string) => void;
  playRange: (r: Range) => void;
  seek: (t: number) => void;
  mode: TrimMode;
  setMode: (m: TrimMode) => void;
  join: boolean;
  setJoin: (j: boolean) => void;
  chapters: Chapter[];
  /** Replace the clip list (quick split helpers). */
  replaceRanges: (spans: Span[], join: boolean) => void;
  exportClips: () => void;
}

const shift = (keyframe: number | null | undefined, start: number) =>
  keyframe !== null && keyframe !== undefined && start - keyframe > 0.05 ? start - keyframe : 0;

export function TrimPanel(p: Props) {
  const canAdd = p.inPoint !== null && p.outPoint !== null && p.outPoint > p.inPoint;
  const pendingShift = p.mode === "fast" && p.inPoint !== null ? shift(p.pendingKeyframe, p.inPoint) : 0;
  const total = totalDuration(p.ranges);
  const [every, setEvery] = useState(60);
  const [parts, setParts] = useState(2);
  const replace = (spans: Span[], join = false) => {
    if (p.ranges.length && !window.confirm(`Replace the ${p.ranges.length} clip${p.ranges.length === 1 ? "" : "s"} in the list?`)) return;
    p.replaceRanges(spans, join);
  };

  return (
    <>

      <section className="card">
        <div className="inout">
          {(["in", "out"] as const).map((kind) => {
            const value = kind === "in" ? p.inPoint : p.outPoint;
            const set = (t: number) => {
              const c = Math.min(p.duration, Math.max(0, t));
              (kind === "in" ? p.setIn : p.setOut)(c);
              p.seek(c);
            };
            const frame = 1 / (p.fps || 30);
            const key = kind === "in" ? "I" : "O";
            return (
              <div key={kind} className={`inout-row ${kind}`}>
                <button
                  className="inout-label"
                  disabled={value === null}
                  title={`Go to ${kind.toUpperCase()}`}
                  onClick={() => value !== null && p.seek(value)}
                >
                  {kind.toUpperCase()}
                </button>
                <TimeBlocks label={kind.toUpperCase()} value={value} max={p.duration} onChange={set} />
                <span className="nudge">
                  <button title="1 frame earlier" disabled={value === null} onClick={() => value !== null && set(value - frame)}>−1f</button>
                  <button title="1 frame later" disabled={value === null} onClick={() => value !== null && set(value + frame)}>+1f</button>
                </span>
                <button title={`Set ${kind.toUpperCase()} to the playhead (${key})`} onClick={() => (kind === "in" ? p.setIn : p.setOut)(p.time)}>
                  Set ({key})
                </button>
              </div>
            );
          })}
        </div>
        <p className="hint dim small">Drag the IN/OUT markers on the timeline, or click a block and type or scroll. ↑/↓ change a block, Shift ×10.</p>
        {p.inPoint !== null && p.outPoint !== null && p.outPoint <= p.inPoint && (
          <p className="warn">OUT must be after IN.</p>
        )}
        {pendingShift > 0 && (
          <p className="note">
            Fast mode will start this clip at {formatTime(p.pendingKeyframe!)} ({pendingShift.toFixed(2)} s early, at the
            previous keyframe).
          </p>
        )}
        <div className="row">
          <button className="primary" disabled={!canAdd} onClick={p.addRange} title="Add clip (Enter)">
            + Add clip {canAdd ? `(${formatTime(p.outPoint! - p.inPoint!)})` : ""}
          </button>
          {(p.inPoint !== null || p.outPoint !== null) && (
            <button onClick={() => { p.setIn(null); p.setOut(null); }}>Clear</button>
          )}
        </div>
      </section>

      <section className="card clips">
        <div className="card-head">
          <h3>Clips ({p.ranges.length})</h3>
          {p.ranges.length > 0 && <span className="dim">total {formatTime(total)}</span>}
        </div>
        {p.ranges.length === 0 ? (
          <p className="dim empty">Set IN and OUT, then add a clip. Add several to export many clips at once, or join them.</p>
        ) : (
          <ol>
            {p.ranges.map((r, i) => {
              const s = p.mode === "fast" ? shift(r.keyframe, r.start) : 0;
              return (
                <li key={r.id}>
                  <span className="clip-n">{i + 1}</span>
                  <div className="clip-body">
                    <div className="clip-times">
                        <TimeBlocks compact label={`Clip ${i + 1} start`} value={r.start} max={p.duration} onChange={(t) => p.updateRange(r.id, { start: t })} />
                      <span className="dim">→</span>
                        <TimeBlocks compact label={`Clip ${i + 1} end`} value={r.end} max={p.duration} onChange={(t) => p.updateRange(r.id, { end: t })} />
                    </div>
                    <div className="clip-meta">
                      <span className="dim">{formatTime(r.end - r.start)}</span>
                      {r.end <= r.start && <span className="warn">end before start</span>}
                      {s > 0 && <span className="note small">fast start −{s.toFixed(2)} s</span>}
                      <span className="clip-actions">
                        <button title="Play this clip" onClick={() => p.playRange(r)}>▶</button>
                        <button title="Go to start" onClick={() => p.seek(r.start)}>⇤</button>
                        <button title="Remove" onClick={() => p.removeRange(r.id)}>✕</button>
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="card quick">
        <h3>Quick split</h3>
        <p className="dim small card-note">Fills the clip list. Check it, then export.</p>
        <div className="quick-row">
          <button disabled={!canAdd} title={canAdd ? "" : "Set IN and OUT first"}
            onClick={() => replace(invertSpan(p.duration, { start: p.inPoint!, end: p.outPoint! }), true)}>
            Cut out IN → OUT
          </button>
          <span className="dim small">keeps the rest, joined</span>
        </div>
        <div className="quick-row">
          <button onClick={() => replace(splitEvery(p.duration, every))}>Split every</button>
          <input type="number" className="num" aria-label="Split every seconds" min={1} value={every}
            onChange={(e) => setEvery(Math.max(1, Number(e.target.value) || 1))} onKeyDown={(e) => e.stopPropagation()} />
          <span className="dim small">s ({Math.ceil(p.duration / every)} clips)</span>
        </div>
        <div className="quick-row">
          <button onClick={() => replace(splitInto(p.duration, parts))}>Split into</button>
          <input type="number" className="num" aria-label="Split into parts" min={2} max={100} value={parts}
            onChange={(e) => setParts(Math.min(100, Math.max(2, Number(e.target.value) || 2)))} onKeyDown={(e) => e.stopPropagation()} />
          <span className="dim small">equal parts</span>
        </div>
        {p.chapters.length > 1 && (
          <div className="quick-row">
            <button onClick={() => replace(p.chapters.map((c) => ({ start: c.start, end: c.end })))}>Split by chapters</button>
            <span className="dim small">{p.chapters.length} chapters</span>
          </div>
        )}
      </section>
      <section className="card export">
        <h3>Export</h3>
        <fieldset className="segmented" aria-label="Trim mode">
          <label className={p.mode === "fast" ? "on" : ""}>
            <input type="radio" checked={p.mode === "fast"} onChange={() => p.setMode("fast")} />
            <strong>Fast</strong>
            <small>No quality loss, seconds to export. Starts at the nearest keyframe before IN.</small>
          </label>
          <label className={p.mode === "precise" ? "on" : ""}>
            <input type="radio" checked={p.mode === "precise"} onChange={() => p.setMode("precise")} />
            <strong>Precise</strong>
            <small>Exact frames. Re-encodes to high-quality H.264 MP4, so it takes longer.</small>
          </label>
        </fieldset>

        <label className="check">
          <input type="checkbox" checked={p.join} disabled={p.ranges.length < 2} onChange={(e) => p.setJoin(e.target.checked)} />
          Join clips into one file
        </label>

        <button className="primary big" disabled={p.ranges.length === 0 || p.ranges.some((r) => r.end <= r.start)} onClick={p.exportClips}>
          Export {p.join && p.ranges.length > 1 ? "1 joined file" : `${p.ranges.length || ""} clip${p.ranges.length === 1 ? "" : "s"}`}
        </button>
      </section>
    </>
  );
}
