import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Range } from "../lib/commands";
import { formatTime, roundMs } from "../lib/timecode";
import { clampView, followView, panView, tickLabel, tickStep, ticks, zoomView, type View } from "../lib/timeline";

type DragKind = "seek" | "in" | "out" | "start" | "end";

interface Drag {
  kind: DragKind;
  id?: string;
  x: number;
  t: number;
}

interface Props {
  duration: number;
  time: number;
  fps: number;
  inPoint: number | null;
  outPoint: number | null;
  ranges: Range[];
  onSeek: (t: number) => void;
  onSetIn: (t: number) => void;
  onSetOut: (t: number) => void;
  onUpdateRange: (id: string, patch: Partial<Range>) => void;
}

/**
 * Zoomable timeline. Scroll or pinch to zoom around the pointer, scroll
 * sideways (or Shift+scroll) to pan. Drag the IN/OUT markers or a clip's
 * edges to adjust them; hold Shift while dragging for 10× finer control.
 * The video follows whatever you drag, so you see the frame you're on.
 */
export function Timeline(p: Props) {
  const { duration, time, fps, inPoint, outPoint, ranges } = p;
  const bar = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [view, setView] = useState<View>({ start: 0, end: duration });
  const [drag, setDrag] = useState<Drag | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  // New file: show all of it.
  useEffect(() => setView({ start: 0, end: duration }), [duration]);

  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 800));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep the playhead on screen while playing or stepping.
  useEffect(() => {
    if (!drag) setView((v) => followView(v, time, duration));
  }, [time, duration, drag]);

  const span = Math.max(1e-6, view.end - view.start);
  const perPx = span / width;
  const x = (t: number) => ((t - view.start) / span) * 100;
  const tAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return view.start + ((clientX - r.left) / r.width) * span;
  };
  const clampT = (t: number) => roundMs(Math.min(duration, Math.max(0, t)));

  // Wheel: vertical or pinch zooms around the pointer, horizontal pans.
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      const r = el.getBoundingClientRect();
      const s = v.end - v.start;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const d = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        setView(panView(v, (d / r.width) * s, duration));
      } else {
        const anchor = v.start + ((e.clientX - r.left) / r.width) * s;
        setView(zoomView(v, Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.003)), anchor, duration));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [duration]);

  // Handles capture the pointer; their move/up events bubble to the bar.
  const begin = (e: React.PointerEvent, kind: DragKind, t: number, id?: string) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    (document.activeElement as HTMLElement | null)?.blur?.();
    setDrag({ kind, id, x: e.clientX, t });
    if (kind === "seek") p.onSeek(clampT(t));
  };

  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const fine = e.shiftKey ? 0.1 : 1;
    const t = clampT(drag.kind === "seek" && !e.shiftKey ? tAt(e.clientX) : drag.t + (e.clientX - drag.x) * perPx * fine);
    if (drag.kind === "in") p.onSetIn(t);
    if (drag.kind === "out") p.onSetOut(t);
    if (drag.kind === "start" && drag.id) p.onUpdateRange(drag.id, { start: t });
    if (drag.kind === "end" && drag.id) p.onUpdateRange(drag.id, { end: t });
    p.onSeek(t);
  };

  const end = () => setDrag(null);

  const step = tickStep(span, width);
  const showFrames = fps > 0 && 1 / fps / perPx >= 6;
  const frameLines = showFrames ? ticks(view, 1 / fps).slice(0, 400) : [];
  const zoom = duration / span;

  const marker = (kind: "in" | "out", t: number) => (
    <div
      className={`tl-marker ${kind}${drag?.kind === kind ? " active" : ""}`}
      style={{ left: `${x(t)}%` }}
      title={`${kind.toUpperCase()} ${formatTime(t)} (drag to adjust, Shift for fine)`}
      onPointerDown={(e) => begin(e, kind, t)}
    >
      <span className="tl-tab">{kind.toUpperCase()}</span>
    </div>
  );

  return (
    <div className="timeline">
      <div className="tl-toolbar">
        <button title="Zoom out" onClick={() => setView(zoomView(view, 2, time, duration))}>−</button>
        <input
          type="range"
          aria-label="Zoom"
          min={0}
          max={1000}
          value={Math.round((Math.log(zoom) / Math.log(Math.max(1.0001, duration / 0.25))) * 1000)}
          onChange={(e) => {
            const z = Math.exp((Number(e.target.value) / 1000) * Math.log(Math.max(1.0001, duration / 0.25)));
            setView(zoomView(view, duration / z / span, time, duration));
          }}
        />
        <button title="Zoom in" onClick={() => setView(zoomView(view, 0.5, time, duration))}>+</button>
        <button title="Show the whole video" onClick={() => setView({ start: 0, end: duration })}>Fit</button>
        {inPoint !== null && outPoint !== null && outPoint > inPoint && (
          <button
            title="Zoom to the IN–OUT selection"
            onClick={() => {
              const pad = (outPoint - inPoint) * 0.1;
              setView(clampView({ start: inPoint - pad, end: outPoint + pad }, duration));
            }}
          >
            Zoom to IN–OUT
          </button>
        )}
        <span className="dim small tl-scale">
          {span < 1 ? `${Math.round(span * 1000)} ms` : formatTime(span)} shown · {perPx < 0.001 ? `${(perPx * 1000).toFixed(2)} ms` : perPx < 1 ? `${Math.round(perPx * 1000)} ms` : `${perPx.toFixed(1)} s`}/px
          {showFrames ? " · frames" : ""}
        </span>
      </div>

      <div
        ref={bar}
        className="timeline-bar"
        role="slider"
        aria-label="Timeline"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={time}
        onPointerDown={(e) => begin(e, "seek", tAt(e.clientX))}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        {frameLines.map((t) => (
          <div key={`f${t}`} className="tl-frame" style={{ left: `${x(t)}%` }} />
        ))}
        {ticks(view, step).map((t) => (
          <div key={`t${t}`} className="tl-tick" style={{ left: `${x(t)}%` }} />
        ))}

        {ranges.map((r, i) => (
          <div
            key={r.id}
            className="tl-range"
            style={{ left: `${x(r.start)}%`, width: `${x(r.end) - x(r.start)}%` }}
            title={`Clip ${i + 1}: ${formatTime(r.start)} → ${formatTime(r.end)}`}
          >
            <span>{i + 1}</span>
            <div
              className="tl-edge start"
              title="Drag to change the clip start"
              onPointerDown={(e) => begin(e, "start", r.start, r.id)}
            />
            <div
              className="tl-edge end"
              title="Drag to change the clip end"
              onPointerDown={(e) => begin(e, "end", r.end, r.id)}
            />
          </div>
        ))}

        {inPoint !== null && (outPoint ?? time) > inPoint && (
          <div className="tl-pending" style={{ left: `${x(inPoint)}%`, width: `${x(outPoint ?? time) - x(inPoint)}%` }} />
        )}
        {inPoint !== null && marker("in", inPoint)}
        {outPoint !== null && marker("out", outPoint)}
        <div className="tl-playhead" style={{ left: `${x(time)}%` }} />
      </div>

      <div className="tl-labels">
        {ticks(view, step).map((t) => (
          <span key={t} className={x(t) < 4 ? "first" : x(t) > 94 ? "last" : undefined} style={{ left: `${x(t)}%` }}>
            {tickLabel(t, step, duration)}
          </span>
        ))}
      </div>
      {zoom > 1.01 && (
        <div className="tl-overview" title="Visible part of the video">
          <div style={{ left: `${(view.start / duration) * 100}%`, width: `${(span / duration) * 100}%` }} />
        </div>
      )}
    </div>
  );
}
