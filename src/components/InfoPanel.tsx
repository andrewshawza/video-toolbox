import { formatBytes, type MediaInfo } from "../lib/media";
import { basename } from "../lib/paths";
import { formatTime } from "../lib/timecode";

export function InfoPanel({ info, previewNote }: { info: MediaInfo; previewNote: string | null }) {
  const v = info.video;
  const rows: [string, string][] = [
    ["File", basename(info.path)],
    ["Size", formatBytes(info.size)],
    ["Duration", formatTime(info.duration)],
    ["Container", info.container.split(",")[0]],
    ["Bitrate", info.bitRate ? `${(info.bitRate / 1_000_000).toFixed(1)} Mb/s` : "–"],
  ];
  if (v) {
    rows.push(
      ["Video", `${v.codec.toUpperCase()} ${v.width}×${v.height}`],
      ["Frame rate", `${v.fps.toFixed(v.fps % 1 ? 3 : 0)} fps`],
      ["Pixel format", `${v.pixFmt}${v.hdr ? " · HDR" : ""}`],
    );
    if (v.rotation) rows.push(["Rotation", `${v.rotation}°`]);
  }
  info.audio.forEach((a, i) =>
    rows.push([`Audio ${i + 1}`, `${a.codec.toUpperCase()} ${a.channels}ch ${a.sampleRate / 1000}kHz${a.language ? ` · ${a.language}` : ""}`]),
  );
  info.subtitles.forEach((s, i) => rows.push([`Subtitle ${i + 1}`, `${s.codec}${s.language ? ` · ${s.language}` : ""}`]));
  if (info.chapters.length) rows.push(["Chapters", String(info.chapters.length)]);

  return (
    <aside className="panel info">
      <h2>File</h2>
      <dl>
        {rows.map(([k, val]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd title={val}>{val}</dd>
          </div>
        ))}
      </dl>
      {previewNote && <p className="note">{previewNote}</p>}
      {v?.hdr && <p className="note">HDR source: Fast mode keeps HDR. Precise mode writes 8-bit H.264 without tone mapping, so colours may look washed out.</p>}
    </aside>
  );
}
