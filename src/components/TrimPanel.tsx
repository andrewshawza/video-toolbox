import type { Range, TrimMode } from "../lib/commands";
import { totalDuration } from "../lib/commands";
import { basename } from "../lib/paths";
import { formatTime } from "../lib/timecode";
import { TimeField } from "./TimeField";

export interface ClipRange extends Range {
  /** Fast mode only: where the cut will really start (keyframe), if known. */
  keyframe?: number | null;
}

interface Props {
  duration: number;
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
  outDir: string;
  chooseOutDir: () => void;
  exportClips: () => void;
}

const shift = (keyframe: number | null | undefined, start: number) =>
  keyframe !== null && keyframe !== undefined && start - keyframe > 0.05 ? start - keyframe : 0;

export function TrimPanel(p: Props) {
  const canAdd = p.inPoint !== null && p.outPoint !== null && p.outPoint > p.inPoint;
  const pendingShift = p.mode === "fast" && p.inPoint !== null ? shift(p.pendingKeyframe, p.inPoint) : 0;
  const total = totalDuration(p.ranges);

  return (
    <aside className="panel trim">
      <h2>Trim</h2>

      <section className="card">
        <div className="inout">
          <label>
            <span>IN</span>
            <TimeField label="IN point" value={p.inPoint} max={p.duration} onChange={p.setIn} />
            <button title="Set IN to the playhead (I)" onClick={() => p.setIn(p.time)}>Set (I)</button>
          </label>
          <label>
            <span>OUT</span>
            <TimeField label="OUT point" value={p.outPoint} max={p.duration} onChange={p.setOut} />
            <button title="Set OUT to the playhead (O)" onClick={() => p.setOut(p.time)}>Set (O)</button>
          </label>
        </div>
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
                      <TimeField label={`Clip ${i + 1} start`} value={r.start} max={p.duration} onChange={(t) => p.updateRange(r.id, { start: t })} />
                      <span className="dim">→</span>
                      <TimeField label={`Clip ${i + 1} end`} value={r.end} max={p.duration} onChange={(t) => p.updateRange(r.id, { end: t })} />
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

        <div className="outdir">
          <span className="dim">Save to</span>
          <code title={p.outDir}>{basename(p.outDir) || p.outDir}</code>
          <button onClick={p.chooseOutDir}>Change…</button>
        </div>

        <button className="primary big" disabled={p.ranges.length === 0 || p.ranges.some((r) => r.end <= r.start)} onClick={p.exportClips}>
          Export {p.join && p.ranges.length > 1 ? "1 joined file" : `${p.ranges.length || ""} clip${p.ranges.length === 1 ? "" : "s"}`}
        </button>
      </section>
    </aside>
  );
}
