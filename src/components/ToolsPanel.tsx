import { useState, type ReactNode } from "react";
import { basename } from "../lib/paths";
import { AudioPanel } from "./tools/AudioPanel";
import type { ToolContext } from "./tools/context";
import { ConvertPanel } from "./tools/ConvertPanel";
import { GifPanel } from "./tools/GifPanel";
import { SheetPanel } from "./tools/SheetPanel";
import { ShotsPanel } from "./tools/ShotsPanel";
import { SubsPanel } from "./tools/SubsPanel";

export type Tab = "trim" | "shots" | "sheet" | "convert" | "audio" | "subs" | "gif";

const TABS: [Tab, string][] = [
  ["trim", "Trim"], ["shots", "Shots"], ["sheet", "Sheet"], ["convert", "Convert"], ["audio", "Audio"], ["subs", "Subs"], ["gif", "GIF"],
];

interface Props {
  ctx: ToolContext;
  trim: ReactNode;
  chooseOutDir: () => void;
}

export function ToolsPanel({ ctx, trim, chooseOutDir }: Props) {
  const [tab, setTab] = useState<Tab>("trim");
  return (
    <aside className="panel tools">
      <nav className="tabs" role="tablist">
        {TABS.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{label}</button>
        ))}
      </nav>
      <div className="outdir">
        <span className="dim">Save to</span>
        <code title={ctx.outDir}>{basename(ctx.outDir) || ctx.outDir}</code>
        <button onClick={chooseOutDir}>Change…</button>
      </div>
      <div className="tool-body" role="tabpanel">
        {tab === "trim" && trim}
        {tab === "shots" && <ShotsPanel ctx={ctx} />}
        {tab === "sheet" && <SheetPanel ctx={ctx} />}
        {tab === "convert" && <ConvertPanel ctx={ctx} />}
        {tab === "audio" && <AudioPanel ctx={ctx} />}
        {tab === "subs" && <SubsPanel ctx={ctx} />}
        {tab === "gif" && <GifPanel ctx={ctx} />}
      </div>
    </aside>
  );
}
