/** Typed wrappers around the Rust commands in src-tauri/src/lib.rs. */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";

export interface Tools {
  /** Optional filters this FFmpeg has: "drawtext", "subtitles". */
  filters: string[];
  ffmpeg: string;
  ffprobe: string;
  version: string;
}

export interface JobProgress {
  id: string;
  seconds: number;
}

export interface JobDone {
  id: string;
  ok: boolean;
  cancelled: boolean;
  error: string | null;
}

export const backend = {
  toolsStatus: () => invoke<Tools>("tools_status"),
  ffprobe: (args: string[]) => invoke<string>("ffprobe", { args }),
  runJob: (id: string, args: string[], output?: string) => invoke<void>("run_job", { id, args, output }),
  cancelJob: (id: string) => invoke<void>("cancel_job", { id }),
  uniquePath: (path: string) => invoke<string>("unique_path", { path }),
  proxyPath: (source: string) => invoke<{ path: string; exists: boolean }>("proxy_path", { source }),
  writeTempFile: (name: string, contents: string) => invoke<string>("write_temp_file", { name, contents }),
  ffmpegOutput: (args: string[]) => invoke<string>("ffmpeg_output", { args }),
  fontPath: () => invoke<string | null>("font_path"),
  copyToTemp: (source: string, name: string) => invoke<string>("copy_to_temp", { source, name }),
  makeDir: (path: string) => invoke<string>("make_dir", { path }),
  fileUrl: (path: string) => convertFileSrc(path),
  reveal: (path: string) => revealItemInDir(path),
  onProgress: (cb: (p: JobProgress) => void) => listen<JobProgress>("job-progress", (e) => cb(e.payload)),
  onDone: (cb: (d: JobDone) => void) => listen<JobDone>("job-done", (e) => cb(e.payload)),
  pickVideo: async () => {
    const r = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Video", extensions: ["mp4", "mov", "m4v", "mkv", "webm", "avi", "mts", "m2ts", "ts", "wmv", "flv", "mpg", "mpeg", "3gp"] }],
    });
    return typeof r === "string" ? r : null;
  },
  pickFile: async (name: string, extensions: string[]) => {
    const r = await open({ multiple: false, directory: false, filters: [{ name, extensions }] });
    return typeof r === "string" ? r : null;
  },
  pickFolder: async (defaultPath?: string) => {
    const r = await open({ directory: true, multiple: false, defaultPath });
    return typeof r === "string" ? r : null;
  },
};
