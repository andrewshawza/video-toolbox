import { useState } from "react";
import { backend } from "../../lib/backend";
import { buildGifArgs, spanDuration } from "../../lib/builders";
import { hasSelection, outFile, selectionSpan, type ToolContext } from "./context";
import { RangeChoice, Row, Section, Select } from "./ui";

export function GifPanel({ ctx }: { ctx: ToolContext }) {
  const [fps, setFps] = useState(12);
  const [width, setWidth] = useState(480);
  const [useSel, setUseSel] = useState(hasSelection(ctx));
  const span = selectionSpan(ctx, useSel);
  const len = spanDuration(span, ctx.info.duration);

  const make = () => {
    const src = ctx.info.path;
    ctx.enqueue({
      label: `GIF ${width}px ${fps} fps`,
      duration: len,
      prepare: async () => {
        const output = await backend.uniquePath(outFile(ctx, `${width}px`, "gif"));
        return { output, args: buildGifArgs(src, output, span, fps, width) };
      },
    });
  };

  return (
    <>
      <Section title="Animated GIF" note="Uses an optimised colour palette. GIFs get big fast: keep them short and small.">
        <RangeChoice ctx={ctx} useSel={useSel} setUseSel={setUseSel} />
        <Row label="Width"><Select label="GIF width" value={width} onChange={setWidth} options={[[320, "320 px"], [480, "480 px"], [640, "640 px"], [800, "800 px"]]} /></Row>
        <Row label="Frame rate"><Select label="GIF frame rate" value={fps} onChange={setFps} options={[[8, "8 fps"], [12, "12 fps"], [15, "15 fps"], [20, "20 fps"], [25, "25 fps"]]} /></Row>
        <p className="dim small">{Math.round(len * fps)} frames over {len.toFixed(1)} s.</p>
        {len > 30 && <p className="warn">That's {Math.round(len)} s. Set IN and OUT for a shorter GIF.</p>}
      </Section>
      <button className="primary big" onClick={make}>Make GIF</button>
    </>
  );
}
