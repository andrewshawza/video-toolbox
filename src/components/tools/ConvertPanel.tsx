import { useState } from "react";
import { backend } from "../../lib/backend";
import {
  buildConvertArgs, buildCropDetectArgs, convertOutDuration, DEFAULT_CONVERT, FORMAT_EXT, parseCropDetect,
  type ConvertOptions, type Quality, type Resize, type VideoFormat,
} from "../../lib/builders";
import { newId } from "../../lib/jobs";
import { formatTime } from "../../lib/timecode";
import { outFile, selectionSpan, type ToolContext } from "./context";
import { NumberField, RangeChoice, Row, Section, Segmented, Select } from "./ui";

type SizeKey = "original" | "2160" | "1440" | "1080" | "720" | "480" | "360" | "vertical" | "square" | "custom";

const SIZES: [SizeKey, string][] = [
  ["original", "Original"], ["2160", "2160p (4K)"], ["1440", "1440p"], ["1080", "1080p"], ["720", "720p"], ["480", "480p"], ["360", "360p"],
  ["vertical", "Vertical 1080×1920 (Reels, Shorts)"], ["square", "Square 1080×1080"], ["custom", "Custom…"],
];

/** Output size after crop, rotate and resize, for the summary line. */
function outSize(o: ConvertOptions, w: number, h: number): [number, number] {
  if (o.crop) [w, h] = [o.crop.w, o.crop.h];
  if (o.rotate === 90 || o.rotate === 270) [w, h] = [h, w];
  const r = o.resize;
  if (r.mode === "height") return [Math.round((w * r.height) / h / 2) * 2, r.height];
  if (r.mode === "box") return [r.width, r.height];
  return [w, h];
}

function suffix(o: ConvertOptions, sizeKey: SizeKey): string {
  const parts: string[] = [];
  if (sizeKey !== "original") parts.push(sizeKey === "vertical" || sizeKey === "square" || sizeKey === "custom" ? sizeKey : `${sizeKey}p`);
  if (o.speed !== 1) parts.push(`${o.speed}x`);
  if (o.targetMB) parts.push(`${o.targetMB}MB`);
  if (o.format === "mp4-hevc") parts.push("hevc");
  if (o.format === "mov-prores") parts.push("prores");
  return parts.length ? parts.join("_") : "converted";
}

export function ConvertPanel({ ctx }: { ctx: ToolContext }) {
  const v = ctx.info.video!;
  const [o, setO] = useState<ConvertOptions>(DEFAULT_CONVERT);
  const [sizeKey, setSizeKey] = useState<SizeKey>("original");
  const [custom, setCustom] = useState({ width: 1280, height: 720, fit: "pad" as "pad" | "crop" | "stretch" });
  const [useSel, setUseSel] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [cropMsg, setCropMsg] = useState<string | null>(null);
  const set = (patch: Partial<ConvertOptions>) => setO((p) => ({ ...p, ...patch }));

  const resize: Resize =
    sizeKey === "original" ? { mode: "original" }
    : sizeKey === "vertical" ? { mode: "box", width: 1080, height: 1920, fit: custom.fit }
    : sizeKey === "square" ? { mode: "box", width: 1080, height: 1080, fit: custom.fit }
    : sizeKey === "custom" ? { mode: "box", ...custom }
    : { mode: "height", height: Number(sizeKey) };
  const opts: ConvertOptions = { ...o, resize, span: selectionSpan(ctx, useSel), targetMB: o.format === "mov-prores" ? null : o.targetMB };
  const outDur = convertOutDuration(opts, ctx.info.duration);
  const [ow, oh] = outSize(opts, v.width, v.height);
  const hasAudio = ctx.info.audio.length > 0;
  const cropValid = !o.crop || (o.crop.w > 0 && o.crop.h > 0 && o.crop.x + o.crop.w <= v.width && o.crop.y + o.crop.h <= v.height);

  const detect = async () => {
    setDetecting(true);
    setCropMsg(null);
    try {
      const c = parseCropDetect(await backend.ffmpegOutput(buildCropDetectArgs(ctx.info.path, ctx.info.duration)));
      if (!c || (c.w === v.width && c.h === v.height)) setCropMsg("No black bars found.");
      else { set({ crop: c }); setCropMsg(`Found bars: keeping ${c.w}×${c.h}.`); }
    } catch (e) {
      setCropMsg(`Detection failed: ${String(e)}`);
    } finally {
      setDetecting(false);
    }
  };

  const convert = () => {
    const src = ctx.info.path;
    const ext = FORMAT_EXT[opts.format];
    const sfx = suffix(opts, sizeKey);
    const id = newId("conv");
    // Shared between the two passes of a target-size encode.
    let passlog: Promise<string> | null = null;
    const log = () => (passlog ??= backend.writeTempFile(`${id}-pass`, ""));
    const runs = (output: string, pl: string) => buildConvertArgs(src, output, opts, ctx.info.duration, hasAudio, pl);
    if (runs("x", "x").length === 2) {
      const p1 = ctx.enqueue({
        label: "Analysing (pass 1 of 2)", duration: outDur,
        prepare: async () => ({ args: runs("unused", await log())[0] }),
      });
      ctx.enqueue({
        label: `Convert · ${ow}×${oh} · ≈${opts.targetMB} MB (pass 2 of 2)`, duration: outDur, dependsOn: p1,
        prepare: async () => {
          const output = await backend.uniquePath(outFile(ctx, sfx, ext));
          return { output, args: runs(output, await log())[1] };
        },
      });
    } else {
      ctx.enqueue({
        label: `Convert · ${ow}×${oh} · ${opts.format}`, duration: outDur,
        prepare: async () => {
          const output = await backend.uniquePath(outFile(ctx, sfx, ext));
          return { output, args: runs(output, "")[0] };
        },
      });
    }
  };

  return (
    <>
      <Section title="Part of the video"><RangeChoice ctx={ctx} useSel={useSel} setUseSel={setUseSel} /></Section>

      <Section title="Picture">
        <Row label="Size"><Select label="Output size" value={sizeKey} onChange={setSizeKey} options={SIZES} /></Row>
        {sizeKey === "custom" && (
          <Row label="W × H">
            <NumberField label="Custom width" value={custom.width} min={16} max={7680} step={2} onChange={(w) => setCustom({ ...custom, width: w })} />
            <span className="dim"> × </span>
            <NumberField label="Custom height" value={custom.height} min={16} max={4320} step={2} onChange={(h) => setCustom({ ...custom, height: h })} />
          </Row>
        )}
        {resize.mode === "box" && (
          <Row label="Fit">
            <Segmented label="Fit" value={custom.fit} onChange={(fit) => setCustom({ ...custom, fit })} options={[["pad", "Bars"], ["crop", "Fill (crop)"], ["stretch", "Stretch"]]} />
          </Row>
        )}
        <Row label="Frame rate">
          <Select label="Frame rate" value={o.fps ?? 0} onChange={(f) => set({ fps: f || null })} options={[[0, "Original"], [24, "24 fps"], [25, "25 fps"], [30, "30 fps"], [50, "50 fps"], [60, "60 fps"]]} />
        </Row>
        <Row label="Rotate">
          <div className="btn-row">
            <button title="Rotate left" onClick={() => set({ rotate: (((o.rotate + 270) % 360) as ConvertOptions["rotate"]) })}>⟲</button>
            <button title="Rotate right" onClick={() => set({ rotate: (((o.rotate + 90) % 360) as ConvertOptions["rotate"]) })}>⟳</button>
            <button className={o.flipH ? "on" : ""} aria-pressed={o.flipH} onClick={() => set({ flipH: !o.flipH })}>Flip ↔</button>
            <button className={o.flipV ? "on" : ""} aria-pressed={o.flipV} onClick={() => set({ flipV: !o.flipV })}>Flip ↕</button>
            <span className="dim small">{o.rotate}°</span>
          </div>
        </Row>
        <Row label="Crop">
          <div className="btn-row">
            <button className={o.crop ? "on" : ""} aria-pressed={!!o.crop} onClick={() => set({ crop: o.crop ? null : { x: 0, y: 0, w: v.width, h: v.height } })}>{o.crop ? "On" : "Off"}</button>
            <button disabled={detecting} onClick={detect}>{detecting ? "Detecting…" : "Detect black bars"}</button>
          </div>
        </Row>
        {o.crop && (
          <div className="crop-grid">
            {(["x", "y", "w", "h"] as const).map((k) => (
              <label key={k}><span>{k.toUpperCase()}</span>
                <NumberField label={`Crop ${k}`} value={o.crop![k]} min={0} max={k === "x" || k === "w" ? v.width : v.height} step={2} width={70} onChange={(n) => set({ crop: { ...o.crop!, [k]: n } })} />
              </label>
            ))}
          </div>
        )}
        {cropMsg && <p className="dim small">{cropMsg}</p>}
        {!cropValid && <p className="warn">Crop goes outside the {v.width}×{v.height} picture.</p>}
      </Section>

      <Section title="Timing">
        <Row label="Speed">
          <Select label="Speed" value={o.speed} onChange={(s) => set({ speed: s })} options={[[0.25, "0.25× (slow)"], [0.5, "0.5×"], [0.75, "0.75×"], [1, "Normal"], [1.25, "1.25×"], [1.5, "1.5×"], [2, "2×"], [3, "3×"], [4, "4× (fast)"]]} />
        </Row>
        <Row label="Fade in / out">
          <NumberField label="Fade in seconds" value={o.fadeIn} min={0} max={10} step={0.5} width={56} onChange={(n) => set({ fadeIn: n })} />
          <span className="dim"> / </span>
          <NumberField label="Fade out seconds" value={o.fadeOut} min={0} max={10} step={0.5} width={56} onChange={(n) => set({ fadeOut: n })} />
          <span className="dim small"> s</span>
        </Row>
      </Section>

      <Section title="Sound">
        <Row label="Audio">
          <Segmented label="Audio" value={o.audio} onChange={(a) => set({ audio: a })} options={[["keep", "Keep"], ["normalize", "Normalise"], ["remove", "Remove"]]} />
        </Row>
        {o.audio !== "remove" && (
          <Row label="Volume">
            <NumberField label="Volume dB" value={o.volumeDb} min={-30} max={30} step={1} width={56} onChange={(n) => set({ volumeDb: n })} />
            <span className="dim small"> dB</span>
          </Row>
        )}
        {!hasAudio && <p className="dim small">This video has no audio.</p>}
      </Section>

      <Section title="Output">
        <Row label="Format">
          <Select<VideoFormat> label="Output format" value={o.format} onChange={(f) => set({ format: f })} options={[["mp4-h264", "MP4 · H.264 (plays everywhere)"], ["mp4-hevc", "MP4 · HEVC (smaller, Apple)"], ["mov-prores", "MOV · ProRes (for editing)"], ["webm-vp9", "WebM · VP9 (web)"]]} />
        </Row>
        <Row label="Quality">
          <Segmented<Quality> label="Quality" value={o.quality} onChange={(q) => set({ quality: q })} options={[["high", "High"], ["medium", "Balanced"], ["small", "Small"]]} />
        </Row>
        {o.format !== "mov-prores" && (
          <Row label="Target size">
            <label className="check inline">
              <input type="checkbox" checked={!!o.targetMB} onChange={(e) => set({ targetMB: e.target.checked ? 16 : null })} />
              {o.targetMB ? "" : "Off"}
            </label>
            {o.targetMB !== null && (
              <>
                <NumberField label="Target size MB" value={o.targetMB} min={1} max={10000} onChange={(n) => set({ targetMB: n })} />
                <span className="dim small"> MB · two passes</span>
              </>
            )}
          </Row>
        )}
        <p className="summary">→ {ow}×{oh} · {formatTime(outDur)} · .{FORMAT_EXT[opts.format]}</p>
      </Section>
      <button className="primary big" disabled={!cropValid} onClick={convert}>Convert</button>
    </>
  );
}
