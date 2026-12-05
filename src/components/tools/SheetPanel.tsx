import { useState } from "react";
import { backend } from "../../lib/backend";
import { buildContactSheetArgs } from "../../lib/builders";
import { newId } from "../../lib/jobs";
import { formatBytes } from "../../lib/media";
import { basename } from "../../lib/paths";
import { formatTime } from "../../lib/timecode";
import { outFile, selectionSpan, type ToolContext } from "./context";
import { NumberField, RangeChoice, Row, Section, Segmented, Select } from "./ui";

export function SheetPanel({ ctx }: { ctx: ToolContext }) {
  const [cols, setCols] = useState(4);
  const [rows, setRows] = useState(5);
  const [tileWidth, setTileWidth] = useState(320);
  const [timestamps, setTimestamps] = useState(true);
  const [header, setHeader] = useState(true);
  const [background, setBackground] = useState("16171a");
  const [format, setFormat] = useState<"jpg" | "png">("jpg");
  const [useSel, setUseSel] = useState(false);
  const span = selectionSpan(ctx, useSel);
  const pad = Math.max(4, Math.round(tileWidth / 50));
  const totalWidth = cols * tileWidth + (cols + 1) * pad;
  const needsFont = timestamps || header;

  const create = () => {
    const { info } = ctx;
    const v = info.video!;
    const lines = [
      basename(info.path),
      [formatTime(info.duration, false), `${v.width}×${v.height}`, `${v.codec.toUpperCase()} ${v.fps.toFixed(2)} fps`,
        info.audio[0] ? `${info.audio[0].codec.toUpperCase()} ${info.audio[0].channels}ch` : "no audio", formatBytes(info.size)].join("  ·  "),
    ];
    const id = newId("sheet");
    ctx.enqueue({
      id,
      label: `Contact sheet ${cols}×${rows}`,
      duration: 0,
      prepare: async () => {
        const output = await backend.uniquePath(outFile(ctx, "contact-sheet", format));
        const headerFile = header ? await backend.writeTempFile(`${id}-header.txt`, lines.join("\n")) : null;
        return {
          output,
          args: buildContactSheetArgs(info.path, output, span, info.duration, {
            cols, rows, tileWidth, timestamps, headerFile, fontFile: ctx.fontPath ?? "", background, format,
          }),
        };
      },
    });
  };

  return (
    <>
      <Section title="Layout" note={`${cols * rows} frames, evenly spaced. About ${totalWidth} px wide.`}>
        <Row label="Grid">
          <NumberField label="Columns" value={cols} min={1} max={10} onChange={setCols} width={52} />
          <span className="dim"> × </span>
          <NumberField label="Rows" value={rows} min={1} max={10} onChange={setRows} width={52} />
        </Row>
        <Row label="Tile width">
          <Select label="Tile width" value={tileWidth} onChange={setTileWidth} options={[[160, "160 px"], [240, "240 px"], [320, "320 px"], [480, "480 px"], [640, "640 px"]]} />
        </Row>
        <Row label="Background">
          <Segmented label="Background" value={background} onChange={setBackground} options={[["16171a", "Dark"], ["000000", "Black"], ["ffffff", "White"]]} />
        </Row>
        <Row label="Format"><Segmented label="Sheet format" value={format} onChange={setFormat} options={[["jpg", "JPG"], ["png", "PNG"]]} /></Row>
        <label className="check"><input type="checkbox" checked={timestamps} onChange={(e) => setTimestamps(e.target.checked)} /> Timestamp on each frame</label>
        <label className="check"><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} /> Header with file details</label>
      </Section>
      <Section title="Frames from">
        <RangeChoice ctx={ctx} useSel={useSel} setUseSel={setUseSel} />
      </Section>
      {needsFont && !ctx.filters.includes("drawtext") && (
        <p className="warn">Timestamps and the header need FFmpeg with text support. Run <code>brew install ffmpeg-full</code> and reopen the app, or turn them off.</p>
      )}
      {needsFont && ctx.filters.includes("drawtext") && !ctx.fontPath && <p className="warn">No system font found for labels. Turn off timestamps and header.</p>}
      <button className="primary big" disabled={needsFont && (!ctx.fontPath || !ctx.filters.includes("drawtext"))} onClick={create}>Create contact sheet</button>
    </>
  );
}
