import { useState } from "react";
import { backend } from "../../lib/backend";
import { buildFrameSeriesArgs, buildSnapshotArgs, spanDuration, type ImageFormat } from "../../lib/builders";
import { joinPath, splitName } from "../../lib/paths";
import { fileSafeTimeMs, formatTime } from "../../lib/timecode";
import { outFile, selectionSpan, type ToolContext } from "./context";
import { NumberField, RangeChoice, Row, Section, Segmented, Select } from "./ui";

const WIDTHS: [number, string][] = [[0, "Original size"], [1920, "1920 px wide"], [1280, "1280 px wide"], [640, "640 px wide"], [320, "320 px wide"]];

/** Saves the frame at `t`. Also used by the S shortcut. */
export function enqueueSnapshot(ctx: ToolContext, t: number, format: ImageFormat = "png", width: number | null = null) {
  ctx.enqueue({
    label: `Frame at ${formatTime(t)}`,
    duration: 0,
    prepare: async () => {
      const output = await backend.uniquePath(outFile(ctx, `frame_${fileSafeTimeMs(t)}`, format));
      return { output, args: buildSnapshotArgs(ctx.info.path, output, t, format, width) };
    },
  });
}

export function ShotsPanel({ ctx }: { ctx: ToolContext }) {
  const [format, setFormat] = useState<ImageFormat>("png");
  const [width, setWidth] = useState(0);
  const [mode, setMode] = useState<"count" | "every">("count");
  const [n, setN] = useState(10);
  const [useSel, setUseSel] = useState(false);
  const span = selectionSpan(ctx, useSel);
  const len = spanDuration(span, ctx.info.duration);
  const every = mode === "every" ? n : len / n;
  const count = mode === "every" ? Math.max(1, Math.floor(len / n)) : n;

  const saveSeries = () => {
    const src = ctx.info.path;
    const { stem } = splitName(src);
    ctx.enqueue({
      label: `${count} frames${span ? " from IN–OUT" : ""}`,
      duration: len,
      prepare: async () => {
        const dir = await backend.makeDir(joinPath(ctx.outDir, `${stem}_frames`));
        return { reveal: dir, args: buildFrameSeriesArgs(src, joinPath(dir, `${stem}_%03d.${format}`), span, every, count, format, width || null) };
      },
    });
  };

  return (
    <>
      <Section title="Image settings">
        <Row label="Format"><Segmented label="Image format" value={format} onChange={setFormat} options={[["png", "PNG"], ["jpg", "JPG"], ["webp", "WebP"]]} /></Row>
        <Row label="Size"><Select label="Image size" value={width} onChange={setWidth} options={WIDTHS} /></Row>
      </Section>

      <Section title="Current frame" note="Saves the frame under the playhead. Shortcut: S.">
        <button className="primary wide" onClick={() => enqueueSnapshot(ctx, ctx.time, format, width || null)}>
          Save frame at {formatTime(ctx.time)}
        </button>
      </Section>

      <Section title="Series of frames" note="Saved into a new folder next to your video.">
        <RangeChoice ctx={ctx} useSel={useSel} setUseSel={setUseSel} />
        <Row label="Take">
          <Segmented label="Series mode" value={mode} onChange={(m) => { setMode(m); setN(m === "count" ? 10 : 5); }} options={[["count", "A number"], ["every", "Every N s"]]} />
        </Row>
        <Row label={mode === "count" ? "Images" : "Seconds"}>
          <NumberField label={mode === "count" ? "Number of images" : "Seconds between images"} value={n} min={1} max={mode === "count" ? 500 : 3600} onChange={setN} />
          <span className="dim small"> {mode === "count" ? `one every ${every.toFixed(1)} s` : `≈ ${count} images`}</span>
        </Row>
        <button className="primary wide" disabled={count > 1000} onClick={saveSeries}>Save {count} images</button>
      </Section>
    </>
  );
}
