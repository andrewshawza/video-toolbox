import { useState } from "react";
import { backend } from "../../lib/backend";
import {
  buildExtractAudioArgs, buildNormalizeArgs, buildRemoveAudioArgs, buildReplaceAudioArgs, spanDuration, type AudioFormat,
} from "../../lib/builders";
import { basename } from "../../lib/paths";
import { outFile, sameContainer, selectionSpan, type ToolContext } from "./context";
import { RangeChoice, Row, Section, Segmented, Select } from "./ui";

export function AudioPanel({ ctx }: { ctx: ToolContext }) {
  const [format, setFormat] = useState<AudioFormat>("mp3");
  const [kbps, setKbps] = useState(192);
  const [useSel, setUseSel] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const [mode, setMode] = useState<"replace" | "mix">("replace");
  const [lufs, setLufs] = useState(-14);
  const { info } = ctx;
  const hasAudio = info.audio.length > 0;
  const span = selectionSpan(ctx, useSel);
  const ext = sameContainer(ctx);

  const job = (label: string, duration: number, suffix: string, outExt: string, build: (output: string) => string[]) =>
    ctx.enqueue({
      label, duration,
      prepare: async () => {
        const output = await backend.uniquePath(outFile(ctx, suffix, outExt));
        return { output, args: build(output) };
      },
    });

  return (
    <>
      <Section title="Save the audio" note={hasAudio ? undefined : "This video has no audio."}>
        <RangeChoice ctx={ctx} useSel={useSel} setUseSel={setUseSel} />
        <Row label="Format">
          <Segmented<AudioFormat> label="Audio format" value={format} onChange={setFormat} options={[["mp3", "MP3"], ["m4a", "M4A"], ["wav", "WAV"], ["flac", "FLAC"]]} />
        </Row>
        {(format === "mp3" || format === "m4a") && (
          <Row label="Bitrate"><Select label="Bitrate" value={kbps} onChange={setKbps} options={[[128, "128 kbps"], [192, "192 kbps"], [256, "256 kbps"], [320, "320 kbps"]]} /></Row>
        )}
        <button className="primary wide" disabled={!hasAudio}
          onClick={() => job(`Audio · ${format.toUpperCase()}`, spanDuration(span, info.duration), "audio", format, (o) => buildExtractAudioArgs(info.path, o, span, format, kbps))}>
          Save audio as {format.toUpperCase()}
        </button>
      </Section>

      <Section title="Normalise loudness" note="Evens out the volume to a standard level. The picture is copied, not re-encoded.">
        <Row label="Target">
          <Select label="Loudness target" value={lufs} onChange={setLufs} options={[[-14, "−14 LUFS · YouTube, Spotify"], [-16, "−16 LUFS · Apple, podcasts"], [-23, "−23 LUFS · broadcast (EBU)"]]} />
        </Row>
        <button className="wide" disabled={!hasAudio}
          onClick={() => job(`Normalise to ${lufs} LUFS`, info.duration, "normalised", ext, (o) => buildNormalizeArgs(info.path, o, lufs))}>
          Normalise
        </button>
      </Section>

      <Section title="Replace or add music">
        <div className="btn-row">
          <button onClick={async () => setFile(await backend.pickFile("Audio", ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "aiff", "mp4", "mov"]))}>Choose audio file…</button>
          <span className="dim small file-name" title={file ?? ""}>{file ? basename(file) : "No file chosen"}</span>
        </div>
        <Row label="Mode">
          <Segmented label="Replace or mix" value={mode} onChange={setMode} options={[["replace", "Replace sound"], ["mix", "Mix with original"]]} />
        </Row>
        <button className="wide" disabled={!file || (mode === "mix" && !hasAudio)}
          onClick={() => file && job(mode === "mix" ? "Mix in audio" : "Replace audio", info.duration, mode === "mix" ? "mixed" : "new-audio", ext,
            (o) => buildReplaceAudioArgs(info.path, file, o, mode, hasAudio, info.duration))}>
          {mode === "mix" ? "Mix in" : "Replace"}
        </button>
      </Section>

      <Section title="Remove audio" note="Copies the picture without any sound. Takes seconds.">
        <button className="wide" disabled={!hasAudio}
          onClick={() => job("Remove audio", info.duration, "no-audio", ext, (o) => buildRemoveAudioArgs(info.path, o))}>
          Remove audio
        </button>
      </Section>
    </>
  );
}
