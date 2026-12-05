import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { InfoPanel } from "./components/InfoPanel";
import { Player, type PlayerHandle } from "./components/Player";
import { QueuePanel } from "./components/QueuePanel";
import { ToolsPanel } from "./components/ToolsPanel";
import { TrimPanel, type ClipRange } from "./components/TrimPanel";
import type { NewJob, ToolContext } from "./components/tools/context";
import { enqueueSnapshot } from "./components/tools/ShotsPanel";
import type { Span } from "./lib/builders";
import { backend, type Tools } from "./lib/backend";
import {
  buildClipArgs, buildConcatList, buildFastJoinArgs, buildKeyframeArgs, buildPreciseJoinArgs,
  buildProbeArgs, buildProxyArgs, clipOutputPath, joinedOutputPath, keyframeAtOrBefore,
  totalDuration, type Range, type TrimMode,
} from "./lib/commands";
import { newId, type Job } from "./lib/jobs";
import { isDirectlyPlayable, parseProbe, type MediaInfo } from "./lib/media";
import { basename, dirname } from "./lib/paths";
import { formatTime } from "./lib/timecode";
import "./styles.css";

type Preview =
  | { kind: "none" }
  | { kind: "direct"; src: string }
  | { kind: "building"; jobId: string }
  | { kind: "proxy"; src: string }
  | { kind: "failed"; message: string };

export default function App() {
  const [tools, setTools] = useState<Tools | null>(null);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<Preview>({ kind: "none" });
  const [time, setTime] = useState(0);
  const [inPoint, setInPoint] = useState<number | null>(null);
  const [outPoint, setOutPoint] = useState<number | null>(null);
  const [pendingKeyframe, setPendingKeyframe] = useState<number | null>(null);
  const [ranges, setRanges] = useState<ClipRange[]>([]);
  const [mode, setMode] = useState<TrimMode>("fast");
  const [join, setJoin] = useState(false);
  const [outDir, setOutDir] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [fontPath, setFontPath] = useState<string | null>(null);
  const player = useRef<PlayerHandle>(null);
  const starting = useRef(false);
  const infoRef = useRef<MediaInfo | null>(null);
  infoRef.current = info;

  const patchJob = useCallback((id: string, patch: Partial<Job>) => {
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  }, []);

  // ---- FFmpeg availability -------------------------------------------------
  useEffect(() => {
    backend.toolsStatus().then(setTools, (e) => setToolsError(String(e)));
    backend.fontPath().then(setFontPath, () => setFontPath(null));
  }, []);

  // ---- Job events ----------------------------------------------------------
  useEffect(() => {
    const unProgress = backend.onProgress(({ id, seconds }) =>
      setJobs((js) => js.map((j) => (j.id === id ? { ...j, progress: Math.min(1, seconds / Math.max(0.001, j.duration)) } : j))),
    );
    const unDone = backend.onDone(({ id, ok, cancelled, error }) => {
      setJobs((js) => {
        const job = js.find((j) => j.id === id);
        if (job?.kind === "proxy") {
          setPreview((p) => {
            if (p.kind !== "building" || p.jobId !== id) return p;
            if (ok && job.output) return { kind: "proxy", src: backend.fileUrl(job.output) };
            return { kind: "failed", message: cancelled ? "Preview cancelled." : `Preview failed: ${error ?? "unknown error"}` };
          });
        }
        return js.map((j) =>
          j.id === id
            ? { ...j, status: ok ? "done" : cancelled ? "cancelled" : "failed", progress: ok ? 1 : j.progress, error: error ?? undefined }
            : j,
        );
      });
    });
    return () => {
      void unProgress.then((f) => f());
      void unDone.then((f) => f());
    };
  }, []);

  // ---- Sequential queue runner ----------------------------------------------
  useEffect(() => {
    if (starting.current || jobs.some((j) => j.status === "running")) return;
    const next = jobs.find((j) => j.status === "queued");
    if (!next) return;
    // A job whose prerequisite didn't succeed can't run (e.g. pass 2 after a failed pass 1).
    const dep = next.dependsOn ? jobs.find((j) => j.id === next.dependsOn) : undefined;
    if (next.dependsOn && (!dep || dep.status === "failed" || dep.status === "cancelled")) {
      patchJob(next.id, { status: "cancelled", error: "An earlier step did not finish." });
      return;
    }
    starting.current = true;
    patchJob(next.id, { status: "running", startedAt: Date.now(), progress: 0 });
    next
      .prepare()
      .then(({ args, output, reveal }) => {
        patchJob(next.id, { output, reveal });
        return backend.runJob(next.id, args, output);
      })
      .catch((e) => patchJob(next.id, { status: "failed", error: String(e) }))
      .finally(() => {
        starting.current = false;
      });
  }, [jobs, patchJob]);

  // ---- Opening a file -------------------------------------------------------
  const startProxy = useCallback(async (path: string, duration: number) => {
    const loc = await backend.proxyPath(path);
    if (loc.exists) {
      setPreview({ kind: "proxy", src: backend.fileUrl(loc.path) });
      return;
    }
    const id = newId("proxy");
    setPreview({ kind: "building", jobId: id });
    const job: Job = {
      id, kind: "proxy", label: `Preview for ${basename(path)}`, duration, progress: 0, status: "queued",
      prepare: async () => ({ args: buildProxyArgs(path, loc.path), output: loc.path }),
    };
    // Preview jobs go before queued exports.
    setJobs((js) => {
      const firstQueued = js.findIndex((j) => j.status === "queued");
      return firstQueued < 0 ? [...js, job] : [...js.slice(0, firstQueued), job, ...js.slice(firstQueued)];
    });
  }, []);

  const openFile = useCallback(
    async (path: string) => {
      setLoading(true);
      setLoadError(null);
      // Drop preview jobs for the previous file.
      setJobs((js) => {
        js.filter((j) => j.kind === "proxy" && j.status === "running").forEach((j) => void backend.cancelJob(j.id));
        return js.filter((j) => !(j.kind === "proxy" && j.status === "queued"));
      });
      try {
        const parsed = parseProbe(path, await backend.ffprobe(buildProbeArgs(path)));
        if (!parsed.video) throw new Error("This file has no video stream.");
        setInfo(parsed);
        setRanges([]);
        setInPoint(null);
        setOutPoint(null);
        setTime(0);
        setOutDir(dirname(path));
        if (isDirectlyPlayable(parsed)) setPreview({ kind: "direct", src: backend.fileUrl(path) });
        else await startProxy(path, parsed.duration);
      } catch (e) {
        setLoadError(`Could not open ${basename(path)}: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setLoading(false);
      }
    },
    [startProxy],
  );

  const pickAndOpen = useCallback(async () => {
    const path = await backend.pickVideo();
    if (path) void openFile(path);
  }, [openFile]);

  // Drag and drop a file onto the window.
  useEffect(() => {
    const un = getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "drop" && e.payload.paths.length) void openFile(e.payload.paths[0]);
    });
    return () => void un.then((f) => f());
  }, [openFile]);

  // ---- Keyframe lookups (fast mode accuracy hints) ---------------------------
  const keyframeFor = useCallback(async (t: number): Promise<number | null> => {
    const i = infoRef.current;
    if (!i) return null;
    try {
      const abs = t + i.startTime;
      const csv = await backend.ffprobe(buildKeyframeArgs(i.path, Math.max(0, abs - 30), abs + 0.1));
      return keyframeAtOrBefore(csv, t, i.startTime);
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (inPoint === null) {
      setPendingKeyframe(null);
      return;
    }
    // Debounced: dragging the IN marker changes it many times a second.
    let live = true;
    const t = setTimeout(() => void keyframeFor(inPoint).then((k) => live && setPendingKeyframe(k)), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [inPoint, keyframeFor]);

  // ---- Clip list --------------------------------------------------------------
  const sortRanges = (rs: ClipRange[]) => [...rs].sort((a, b) => a.start - b.start);

  const keyframeTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const refreshKeyframe = useCallback(
    (id: string, start: number) => {
      // Debounced per clip, so dragging a clip edge doesn't spawn ffprobe per mouse move.
      clearTimeout(keyframeTimers.current.get(id));
      keyframeTimers.current.set(
        id,
        setTimeout(() => {
          void keyframeFor(start).then((k) =>
            setRanges((rs) => rs.map((r) => (r.id === id && r.start === start ? { ...r, keyframe: k } : r))),
          );
        }, 250),
      );
    },
    [keyframeFor],
  );

  const addRange = useCallback(() => {
    if (inPoint === null || outPoint === null || outPoint <= inPoint) return;
    const r: ClipRange = { id: newId("clip"), start: inPoint, end: outPoint, keyframe: pendingKeyframe };
    setRanges((rs) => sortRanges([...rs, r]));
    setInPoint(null);
    setOutPoint(null);
  }, [inPoint, outPoint, pendingKeyframe]);

  const updateRange = useCallback(
    (id: string, patch: Partial<Range>) => {
      setRanges((rs) => sortRanges(rs.map((r) => (r.id === id ? { ...r, ...patch } : r))));
      if (patch.start !== undefined) refreshKeyframe(id, patch.start);
    },
    [refreshKeyframe],
  );

  // ---- Export ------------------------------------------------------------------
  const exportClips = useCallback(() => {
    if (!info || ranges.length === 0) return;
    const input = info.path;
    const dir = outDir;
    const m = mode;
    const rs = ranges.map(({ id, start, end }) => ({ id, start, end }));
    const label = m === "fast" ? "fast" : "precise";

    if (join && rs.length > 1) {
      const id = newId("join");
      const hasAudio = info.audio.length > 0;
      setJobs((js) => [
        ...js,
        {
          id, kind: "export", label: `${rs.length} clips joined · ${label}`, duration: totalDuration(rs), progress: 0, status: "queued",
          prepare: async () => {
            const output = await backend.uniquePath(joinedOutputPath(input, dir, m));
            if (m === "precise") return { output, args: buildPreciseJoinArgs(input, output, rs, hasAudio) };
            const list = await backend.writeTempFile(`${id}.ffconcat`, buildConcatList(input, rs));
            return { output, args: buildFastJoinArgs(list, output) };
          },
        },
      ]);
      return;
    }

    setJobs((js) => [
      ...js,
      ...rs.map<Job>((r) => ({
        id: newId("clip"), kind: "export", label: `${formatTime(r.start)} → ${formatTime(r.end)} · ${label}`,
        duration: r.end - r.start, progress: 0, status: "queued",
        prepare: async () => {
          const output = await backend.uniquePath(clipOutputPath(input, dir, r, m));
          return { output, args: buildClipArgs(input, output, r, m) };
        },
      })),
    ]);
  }, [info, ranges, outDir, mode, join]);

  const enqueue = useCallback((j: NewJob) => {
    const id = j.id ?? newId("job");
    setJobs((js) => [...js, { ...j, id, kind: "export", progress: 0, status: "queued" }]);
    return id;
  }, []);

  const replaceRanges = useCallback(
    (spans: Span[], joinThem: boolean) => {
      const rs = spans.map((sp) => ({ id: newId("clip"), start: sp.start, end: sp.end, keyframe: null }));
      setRanges(rs);
      setJoin(joinThem && rs.length > 1);
      setInPoint(null);
      setOutPoint(null);
      rs.forEach((r) => refreshKeyframe(r.id, r.start));
    },
    [refreshKeyframe],
  );

  const ctx: ToolContext | null = info
    ? { info, inPoint, outPoint, time, outDir, fontPath, filters: tools?.filters ?? [], enqueue, seek: (t) => player.current?.seek(t) }
    : null;
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  const cancelJob = useCallback(
    (id: string) => {
      const job = jobs.find((j) => j.id === id);
      if (job?.status === "queued") patchJob(id, { status: "cancelled" });
      else void backend.cancelJob(id);
      if (job?.kind === "proxy") setPreview({ kind: "failed", message: "Preview cancelled." });
    },
    [jobs, patchJob],
  );

  // ---- Keyboard shortcuts --------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.metaKey && e.key === "o") {
        e.preventDefault();
        void pickAndOpen();
        return;
      }
      if (!info || e.metaKey || e.ctrlKey || e.altKey) return;
      // A button keeps focus after it's clicked; Space/Enter should still
      // mean play and add clip, not press that button again.
      if ((e.key === " " || e.key === "Enter") && (e.target as HTMLElement).closest("button")) e.preventDefault();
      const p = player.current;
      switch (e.key) {
        case " ": e.preventDefault(); p?.toggle(); break;
        case "i": case "I": setInPoint(p?.time() ?? time); break;
        case "o": case "O": setOutPoint(p?.time() ?? time); break;
        case "Enter": addRange(); break;
        case "s": case "S": if (ctxRef.current) enqueueSnapshot(ctxRef.current, p?.time() ?? time); break;
        case "ArrowLeft": e.preventDefault(); if (e.shiftKey) p?.nudge(-1); else p?.step(-1); break;
        case "ArrowRight": e.preventDefault(); if (e.shiftKey) p?.nudge(1); else p?.step(1); break;
        case "Home": p?.seek(0); break;
        case "End": p?.seek(info.duration); break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [info, time, addRange, pickAndOpen]);

  // ---- Render ------------------------------------------------------------------------
  if (toolsError) {
    return (
      <div className="splash">
        <h1>FFmpeg is not installed</h1>
        <p>Video Toolbox uses FFmpeg to read and cut video. Install it with Homebrew, then reopen the app:</p>
        <pre>brew install ffmpeg</pre>
        <p className="dim">{toolsError}</p>
      </div>
    );
  }

  const previewSrc = preview.kind === "direct" || preview.kind === "proxy" ? preview.src : null;
  const buildingJob = preview.kind === "building" ? jobs.find((j) => j.id === preview.jobId) : undefined;
  const overlay =
    preview.kind === "building"
      ? `Preparing preview… ${Math.round((buildingJob?.progress ?? 0) * 100)}%`
      : preview.kind === "failed"
        ? preview.message
        : null;
  const previewNote = preview.kind === "proxy" ? "Previewing a low-resolution copy. Exports use the original file." : null;

  return (
    <div className="app">
      <header>
        <button className="primary" onClick={pickAndOpen}>Open video…</button>
        {info ? (
          <span className="title">
            {basename(info.path)}
            <span className="dim">
              {" "}· {info.video?.width}×{info.video?.height} · {info.video?.fps.toFixed(2)} fps · {formatTime(info.duration, false)}
            </span>
          </span>
        ) : (
          <span className="dim">{loading ? "Opening…" : "No file open"}</span>
        )}
        <span className="spacer" />
        {tools && <span className="dim small" title={tools.ffmpeg}>{tools.version.split(" ").slice(0, 3).join(" ")}</span>}
      </header>

      {loadError && <div className="banner error">{loadError} <button className="link" onClick={() => setLoadError(null)}>Dismiss</button></div>}

      {!info ? (
        <div className="dropzone" onClick={pickAndOpen}>
          <div>
            <h1>Drop a video here</h1>
            <p className="dim">or click to choose a file (⌘O)</p>
            <p className="dim small">MP4, MOV, MKV, WebM, AVI, MTS and more</p>
          </div>
        </div>
      ) : (
        <main>
          <InfoPanel info={info} previewNote={previewNote} />
          <section className="center">
            <Player
              ref={player}
              src={previewSrc}
              overlay={overlay}
              duration={info.duration}
              fps={info.video?.fps ?? 30}
              inPoint={inPoint}
              outPoint={outPoint}
              ranges={ranges}
              time={time}
              onTime={setTime}
              onSetIn={setInPoint}
              onSetOut={setOutPoint}
              onUpdateRange={updateRange}
              onError={() => {
                // WebKit refused the original: fall back to a preview copy.
                if (preview.kind === "direct") void startProxy(info.path, info.duration);
              }}
            />
            <p className="shortcuts dim small">
              Space play/pause · ←/→ frame · Shift+←/→ 1 s · I set IN · O set OUT · Enter add clip · S save frame
            </p>
          </section>
          <ToolsPanel
            ctx={ctx!}
            chooseOutDir={async () => {
              const d = await backend.pickFolder(outDir);
              if (d) setOutDir(d);
            }}
            trim={
              <TrimPanel
                duration={info.duration}
                fps={info.video?.fps ?? 30}
                time={time}
                inPoint={inPoint}
                outPoint={outPoint}
                setIn={setInPoint}
                setOut={setOutPoint}
                pendingKeyframe={pendingKeyframe}
                ranges={ranges}
                addRange={addRange}
                updateRange={updateRange}
                removeRange={(id) => setRanges((rs) => rs.filter((r) => r.id !== id))}
                playRange={(r) => player.current?.playRange(r.start, r.end)}
                seek={(t) => player.current?.seek(t)}
                mode={mode}
                setMode={setMode}
                join={join}
                setJoin={setJoin}
                chapters={info.chapters}
                replaceRanges={replaceRanges}
                exportClips={exportClips}
              />
            }
          />
        </main>
      )}

      <QueuePanel
        jobs={jobs}
        cancel={cancelJob}
        reveal={(p) => void backend.reveal(p)}
        clearFinished={() => setJobs((js) => js.filter((j) => j.status === "queued" || j.status === "running"))}
      />
    </div>
  );
}
