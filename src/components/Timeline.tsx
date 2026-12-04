import { useRef } from "react";
import type { Range } from "../lib/commands";
import { formatTime } from "../lib/timecode";

interface Props {
  duration: number;
  time: number;
  inPoint: number | null;
  outPoint: number | null;
  ranges: Range[];
  onSeek: (t: number) => void;
}

/** Click or drag to seek. Shows saved clips, the pending IN/OUT and the playhead. */
export function Timeline({ duration, time, inPoint, outPoint, ranges, onSeek }: Props) {
  const bar = useRef<HTMLDivElement>(null);
  const pct = (t: number) => `${duration > 0 ? Math.min(100, Math.max(0, (t / duration) * 100)) : 0}%`;

  const seekFromEvent = (clientX: number) => {
    const rect = bar.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return;
    onSeek(Math.min(duration, Math.max(0, ((clientX - rect.left) / rect.width) * duration)));
  };

  const pendingStart = inPoint ?? null;
  const pendingEnd = outPoint ?? (inPoint !== null ? time : null);

  return (
    <div className="timeline">
      <div
        ref={bar}
        className="timeline-bar"
        role="slider"
        aria-label="Timeline"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={time}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          seekFromEvent(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) seekFromEvent(e.clientX);
        }}
      >
        {ranges.map((r, i) => (
          <div
            key={r.id}
            className="tl-range"
            style={{ left: pct(r.start), width: `calc(${pct(r.end)} - ${pct(r.start)})` }}
            title={`Clip ${i + 1}: ${formatTime(r.start)} → ${formatTime(r.end)}`}
          >
            <span>{i + 1}</span>
          </div>
        ))}
        {pendingStart !== null && pendingEnd !== null && pendingEnd > pendingStart && (
          <div
            className="tl-pending"
            style={{ left: pct(pendingStart), width: `calc(${pct(pendingEnd)} - ${pct(pendingStart)})` }}
          />
        )}
        {inPoint !== null && <div className="tl-marker in" style={{ left: pct(inPoint) }} title="IN" />}
        {outPoint !== null && <div className="tl-marker out" style={{ left: pct(outPoint) }} title="OUT" />}
        <div className="tl-playhead" style={{ left: pct(time) }} />
      </div>
      <div className="timeline-labels">
        <span>00:00:00</span>
        <span>{formatTime(duration / 2, false)}</span>
        <span>{formatTime(duration, false)}</span>
      </div>
    </div>
  );
}
