export interface VideoStream {
  index: number;
  codec: string;
  width: number;
  height: number;
  fps: number;
  pixFmt: string;
  hdr: boolean;
  rotation: number;
}

export interface AudioStream {
  index: number;
  codec: string;
  channels: number;
  sampleRate: number;
  language?: string;
}

export interface SubtitleStream {
  index: number;
  codec: string;
  language?: string;
}

export interface Chapter {
  start: number;
  end: number;
  title?: string;
}

export interface MediaInfo {
  path: string;
  container: string;
  duration: number;
  startTime: number;
  size: number;
  bitRate: number;
  video?: VideoStream;
  audio: AudioStream[];
  subtitles: SubtitleStream[];
  chapters: Chapter[];
}

function rate(r?: string): number {
  if (!r) return 0;
  const [n, d] = r.split("/").map(Number);
  return d ? n / d : n || 0;
}

const num = (v: unknown) => (v === undefined || v === null || v === "N/A" ? 0 : Number(v) || 0);

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseProbe(path: string, json: string): MediaInfo {
  const data = JSON.parse(json);
  const fmt = data.format ?? {};
  const streams: any[] = data.streams ?? [];

  const v = streams.find(
    (s) => s.codec_type === "video" && !(s.disposition?.attached_pic === 1),
  );
  const rotation =
    num(v?.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation) ||
    num(v?.tags?.rotate);

  return {
    path,
    container: String(fmt.format_name ?? ""),
    duration: num(fmt.duration),
    startTime: num(fmt.start_time),
    size: num(fmt.size),
    bitRate: num(fmt.bit_rate),
    video: v && {
      index: v.index,
      codec: v.codec_name,
      width: num(v.width),
      height: num(v.height),
      fps: rate(v.avg_frame_rate) || rate(v.r_frame_rate),
      pixFmt: v.pix_fmt ?? "",
      hdr: ["smpte2084", "arib-std-b67"].includes(v.color_transfer),
      rotation,
    },
    audio: streams
      .filter((s) => s.codec_type === "audio")
      .map((s) => ({
        index: s.index,
        codec: s.codec_name,
        channels: num(s.channels),
        sampleRate: num(s.sample_rate),
        language: s.tags?.language,
      })),
    subtitles: streams
      .filter((s) => s.codec_type === "subtitle")
      .map((s) => ({ index: s.index, codec: s.codec_name, language: s.tags?.language })),
    chapters: (data.chapters ?? []).map((c: any) => ({
      start: num(c.start_time),
      end: num(c.end_time),
      title: c.tags?.title,
    })),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Whether macOS WebKit can play the file directly. When false, the app
 * makes a low-resolution preview copy. Exports always use the original.
 */
export function isDirectlyPlayable(info: MediaInfo): boolean {
  const containers = ["mov", "mp4", "m4a", "3gp", "3g2", "mj2"];
  const okContainer = info.container.split(",").some((c) => containers.includes(c));
  const okVideo = !info.video || ["h264", "hevc"].includes(info.video.codec);
  const okAudio = info.audio.every((a) => ["aac", "mp3", "alac"].includes(a.codec));
  return okContainer && okVideo && okAudio;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}
