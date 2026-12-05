import { useState } from "react";
import { backend } from "../../lib/backend";
import {
  buildAddSubtitleArgs, buildBurnSubtitleArgs, buildExtractSubtitleArgs, subtitleContainer, TEXT_SUB_CODECS,
  type BurnStyle, type SubFormat,
} from "../../lib/builders";
import { newId } from "../../lib/jobs";
import { basename, splitName } from "../../lib/paths";
import { outFile, type ToolContext } from "./context";
import { Row, Section, Segmented, Select } from "./ui";

const LANGS: [string, string][] = [
  ["eng", "English"], ["nld", "Dutch"], ["afr", "Afrikaans"], ["deu", "German"], ["fra", "French"], ["spa", "Spanish"],
  ["ita", "Italian"], ["por", "Portuguese"], ["zul", "Zulu"], ["xho", "Xhosa"], ["und", "Not specified"],
];
const SUB_EXTS = ["srt", "ass", "ssa", "vtt"];

export function SubsPanel({ ctx }: { ctx: ToolContext }) {
  const { info } = ctx;
  const [file, setFile] = useState<string | null>(null);
  const [lang, setLang] = useState("eng");
  const textTracks = info.subtitles.map((s, i) => ({ ...s, i })).filter((s) => TEXT_SUB_CODECS.includes(s.codec));
  const [burnFrom, setBurnFrom] = useState<"file" | number>("file");
  const [style, setStyle] = useState<BurnStyle>({ size: "medium", colour: "white", position: "bottom", box: false });
  const [extractFmt, setExtractFmt] = useState<SubFormat>("srt");
  const hasAudio = info.audio.length > 0;
  const canBurn = ctx.filters.includes("subtitles");
  const container = subtitleContainer(splitName(info.path).ext);

  const pick = async () => setFile(await backend.pickFile("Subtitles", SUB_EXTS));

  const addSoft = () => {
    if (!file) return;
    const subs = file;
    ctx.enqueue({
      label: `Add ${lang} subtitles`, duration: info.duration,
      prepare: async () => {
        const output = await backend.uniquePath(outFile(ctx, "subs", container));
        return { output, args: buildAddSubtitleArgs(info.path, subs, output, container, lang, info.subtitles.length) };
      },
    });
  };

  const burn = () => {
    const id = newId("burn");
    let dependsOn: string | undefined;
    let subPath: Promise<string>;
    if (burnFrom === "file") {
      if (!file) return;
      const src = file;
      const ext = splitName(src).ext || "srt";
      subPath = Promise.resolve().then(() => backend.copyToTemp(src, `${id}.${ext}`));
    } else {
      // Extract the track to a temp .ass first (keeps its styling), then burn that.
      const track = burnFrom;
      let temp: Promise<string> | null = null;
      const tempPath = () => (temp ??= backend.writeTempFile(`${id}.ass`, ""));
      dependsOn = ctx.enqueue({
        label: "Preparing subtitle track", duration: 0,
        prepare: async () => ({ args: buildExtractSubtitleArgs(info.path, track, await tempPath(), "ass") }),
      });
      subPath = Promise.resolve().then(tempPath);
    }
    ctx.enqueue({
      id, label: "Burn in subtitles", duration: info.duration, dependsOn,
      prepare: async () => {
        const output = await backend.uniquePath(outFile(ctx, "subtitled", "mp4"));
        return { output, args: buildBurnSubtitleArgs(info.path, await subPath, output, style, hasAudio) };
      },
    });
  };

  const extract = (track: number, language?: string) =>
    ctx.enqueue({
      label: `Extract subtitle track ${track + 1}`, duration: 0,
      prepare: async () => {
        const output = await backend.uniquePath(outFile(ctx, `subs-${language ?? track + 1}`, extractFmt));
        return { output, args: buildExtractSubtitleArgs(info.path, track, output, extractFmt) };
      },
    });

  return (
    <>
      <Section title="Subtitle file">
        <div className="btn-row">
          <button onClick={pick}>Choose .srt / .ass / .vtt…</button>
          <span className="dim small file-name" title={file ?? ""}>{file ? basename(file) : "No file chosen"}</span>
        </div>
      </Section>

      <Section title="Add as a track" note={`Viewers can turn these on or off. No re-encoding.${container !== splitName(info.path).ext ? " Saved as MKV, because this format can't hold subtitles." : ""}`}>
        <Row label="Language"><Select label="Subtitle language" value={lang} onChange={setLang} options={LANGS} /></Row>
        <button className="wide" disabled={!file} onClick={addSoft}>Add subtitle track</button>
      </Section>

      <Section title="Burn into the picture" note="Always visible, works everywhere. Re-encodes to H.264 MP4.">
        <Row label="From">
          <Select<"file" | number> label="Burn from" value={burnFrom} onChange={setBurnFrom}
            options={[["file", file ? `File: ${basename(file)}` : "Chosen file"], ...textTracks.map((t): [number, string] => [t.i, `Track ${t.i + 1}: ${t.language ?? t.codec}`])]} />
        </Row>
        <Row label="Size"><Segmented label="Subtitle size" value={style.size} onChange={(size) => setStyle({ ...style, size })} options={[["small", "S"], ["medium", "M"], ["large", "L"]]} /></Row>
        <Row label="Colour"><Segmented label="Subtitle colour" value={style.colour} onChange={(colour) => setStyle({ ...style, colour })} options={[["white", "White"], ["yellow", "Yellow"]]} /></Row>
        <Row label="Position"><Segmented label="Subtitle position" value={style.position} onChange={(position) => setStyle({ ...style, position })} options={[["bottom", "Bottom"], ["top", "Top"]]} /></Row>
        <label className="check"><input type="checkbox" checked={style.box} onChange={(e) => setStyle({ ...style, box: e.target.checked })} /> Dark box behind text</label>
        {!canBurn && <p className="warn">Burning in needs FFmpeg with libass. Run <code>brew install ffmpeg-full</code> and reopen the app.</p>}
        <button className="wide" disabled={!canBurn || (burnFrom === "file" && !file)} onClick={burn}>Burn in subtitles</button>
      </Section>

      <Section title="Tracks in this video" note={info.subtitles.length ? undefined : "This video has no subtitle tracks."}>
        {info.subtitles.length > 0 && (
          <>
            <Row label="Save as"><Segmented<SubFormat> label="Extract format" value={extractFmt} onChange={setExtractFmt} options={[["srt", "SRT"], ["ass", "ASS"], ["vtt", "VTT"]]} /></Row>
            <ul className="track-list">
              {info.subtitles.map((s, i) => {
                const isText = TEXT_SUB_CODECS.includes(s.codec);
                return (
                  <li key={s.index}>
                    <span>Track {i + 1} · {s.language ?? "unknown"} · <span className="dim">{s.codec}</span></span>
                    <button disabled={!isText} title={isText ? "" : "Picture-based subtitles (PGS/DVD) can't be converted to text"} onClick={() => extract(i, s.language)}>Save</button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Section>
    </>
  );
}
