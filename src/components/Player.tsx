import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Range } from "../lib/commands";
import { formatTime } from "../lib/timecode";
import { Timeline } from "./Timeline";

export interface PlayerHandle {
  toggle: () => void;
  seek: (t: number) => void;
  step: (frames: number) => void;
  nudge: (seconds: number) => void;
  playRange: (start: number, end: number) => void;
  time: () => number;
}

interface Props {
  src: string | null;
  overlay: string | null;
  duration: number;
  fps: number;
  inPoint: number | null;
  outPoint: number | null;
  ranges: Range[];
  onTime: (t: number) => void;
  onError: () => void;
  time: number;
  onSetIn: (t: number) => void;
  onSetOut: (t: number) => void;
  onUpdateRange: (id: string, patch: Partial<Range>) => void;
}

export const Player = forwardRef<PlayerHandle, Props>(function Player(
  { src, overlay, duration, fps, inPoint, outPoint, ranges, onTime, onError, time, onSetIn, onSetOut, onUpdateRange },
  ref,
) {
  const video = useRef<HTMLVideoElement>(null);
  const stopAt = useRef<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);

  const clamp = (t: number) => Math.min(duration, Math.max(0, t));

  const seek = useCallback(
    (t: number) => {
      const v = video.current;
      stopAt.current = null;
      if (v) v.currentTime = clamp(t);
      onTime(clamp(t));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [duration, onTime],
  );

  useImperativeHandle(ref, () => ({
    toggle: () => {
      const v = video.current;
      if (!v) return;
      if (v.paused) void v.play();
      else v.pause();
    },
    seek,
    step: (frames) => {
      video.current?.pause();
      seek((video.current?.currentTime ?? 0) + frames / (fps || 30));
    },
    nudge: (s) => seek((video.current?.currentTime ?? 0) + s),
    playRange: (start, end) => {
      const v = video.current;
      if (!v) return;
      v.currentTime = start;
      stopAt.current = end;
      void v.play();
    },
    time: () => video.current?.currentTime ?? 0,
  }));

  // Report time every frame while playing; stop at the end of a played range.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (v) {
        if (stopAt.current !== null && v.currentTime >= stopAt.current) {
          v.pause();
          v.currentTime = stopAt.current;
          stopAt.current = null;
        }
        onTime(v.currentTime);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, onTime]);

  return (
    <div className="player">
      <div className="video-wrap">
        {src ? (
          <video
            ref={video}
            src={src}
            muted={muted}
            preload="auto"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onSeeked={(e) => onTime(e.currentTarget.currentTime)}
            onError={onError}
            onClick={() => (video.current?.paused ? void video.current.play() : video.current?.pause())}
          />
        ) : null}
        {overlay && <div className="video-overlay">{overlay}</div>}
      </div>

      <Timeline
        duration={duration}
        time={time}
        fps={fps}
        inPoint={inPoint}
        outPoint={outPoint}
        ranges={ranges}
        onSeek={seek}
        onSetIn={onSetIn}
        onSetOut={onSetOut}
        onUpdateRange={onUpdateRange}
      />

      <div className="transport">
        <button title="Back 1 second (Shift+←)" onClick={() => seek(time - 1)}>−1s</button>
        <button title="Back 1 frame (←)" onClick={() => { video.current?.pause(); seek(time - 1 / (fps || 30)); }}>−1f</button>
        <button className="play" title="Play / pause (Space)" onClick={() => (video.current?.paused ? void video.current.play() : video.current?.pause())}>
          {playing ? "❚❚" : "▶"}
        </button>
        <button title="Forward 1 frame (→)" onClick={() => { video.current?.pause(); seek(time + 1 / (fps || 30)); }}>+1f</button>
        <button title="Forward 1 second (Shift+→)" onClick={() => seek(time + 1)}>+1s</button>
        <span className="clock">
          {formatTime(time)} <span className="dim">/ {formatTime(duration)}</span>
        </span>
        <button className="mute" title="Mute" onClick={() => setMuted((m) => !m)}>{muted ? "🔇" : "🔊"}</button>
      </div>
    </div>
  );
});
