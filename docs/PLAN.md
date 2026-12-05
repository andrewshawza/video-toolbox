# Video Toolbox: Desktop App Plan

> Working name: **Video Toolbox**. Draft 1, 2026-12-04. Updated the same day with decisions.

## Decisions (2026-12-04)

| Question | Decision | Effect on the plan |
|---|---|---|
| Target OS | macOS only | WebKit plays H.264/HEVC in MP4/MOV natively. Everything else gets a preview proxy. |
| Audience | Just Andrew | GPL FFmpeg is fine. Use Homebrew `ffmpeg` instead of bundling it. Ad-hoc signing only (no Apple Developer account). |
| Scope | One file at a time | Confirmed. No multi-track timeline. |
| Top task | Trimming clips | Phase 1 is focused on trimming: multiple ranges, fast/precise modes, join. Screenshots, contact sheets and resize move to Phase 2. |
| Repo | New repo `video-toolbox` | This repo. |

**Status:** Phase 0, trim-focused Phase 1 and Phase 2 built (Phase 2 without overlays/text and joining other files, which move to Phase 3). See the README for what works and what's known to be limited.


## 1. What it is (and is not)

**It is** a single-video workbench. You open one video file, see its details, preview it, choose operations through forms and buttons, and export the results. Examples: clips, screenshots, contact sheets, resized copies, subtitled versions and compressed versions.

**It is not** a multi-track editor like Premiere or DaVinci Resolve. It has no timeline of many clips, no keyframed effects and no colour grading suite. That scope would take roughly ten times the work. If you want it later, it becomes a separate product decision.

**Engine:** every operation is an FFmpeg command. The app is a GUI that builds FFmpeg commands, runs them, shows progress and manages the outputs. Because of this, "all the supported capabilities" in practice means *the capabilities FFmpeg has*, which is nearly everything a single-file tool needs.

---

## 2. Recommended stack

| Layer | Choice | Why |
|---|---|---|
| Shell | **Tauri 2** | Small installers (about 10 MB plus FFmpeg), runs on macOS, Windows and Linux. You write the UI in React. You need only a little Rust. |
| UI | React + TypeScript + Tailwind | Matches what you already use in the monorepo. |
| Engine | **FFmpeg + ffprobe** bundled as sidecar binaries | Industry standard. One dependency covers all features. |
| Speech-to-text (Phase 3) | whisper.cpp sidecar, or the FFmpeg 8 `whisper` filter | Runs offline. Generates subtitles automatically. |
| State | Zustand | Simple. Enough for one open file and a job queue. |
| Tests | Vitest (command builder), Playwright (UI), ffprobe-based output checks | See section 8. |

**Alternative:** Electron. Use it if you prefer pure JS/TS with no Rust at all. Installers are bigger (about 150 MB) but its Chromium engine plays more formats in the preview. **Recommendation: Tauri**, unless the preview limits in section 6 become a problem in the spike.

**Licence warning:** FFmpeg builds that include `libx264`/`libx265` are GPL. For personal use this does not matter. If you will sell or distribute the app closed-source, use an LGPL build and the platform hardware encoders (VideoToolbox, NVENC, QSV, AMF), or accept GPL. Decide before Phase 4.

---

## 3. Screen layout

```
┌───────────────────────────────────────────────────────────────────────┐
│ [Open file] [Recent ▾]   filename.mp4   1920×1080 · 29.97fps · 12:43  │
├──────────────┬───────────────────────────────────────┬────────────────┤
│ FILE INFO    │                                       │ TOOLS (tabs)   │
│ Container    │          VIDEO PREVIEW                │ ▸ Clip         │
│ Video stream │                                       │ ▸ Screenshots  │
│ Audio streams│                                       │ ▸ Contact sheet│
│ Subtitles    │                                       │ ▸ Resize/Format│
│ Chapters     │  ◀◀  ▶  ▶▶   00:03:12.040 / 12:43.000  │ ▸ Subtitles    │
│ Metadata     │ ├────[====IN======OUT]───────────────┤ │ ▸ Audio        │
│              │  [Set IN (I)] [Set OUT (O)] [Snapshot]│ ▸ Overlay/Text │
│              │  scrubber with thumbnail strip        │ ▸ Effects      │
│              │                                       │ ▸ Compress     │
│              │                                       │ ▸ Batch        │
├──────────────┴───────────────────────────────────────┴────────────────┤
│ JOB QUEUE   ▣ clip_01.mp4  ███████░░ 72%  ETA 0:14  [Cancel]           │
│             ✓ contact_sheet.jpg   [Show in folder] [Open]               │
└───────────────────────────────────────────────────────────────────────┘
```

Every tool panel has the same footer: **Output folder · Filename pattern · [Preview command] · [Add to queue] · [Run now]**. "Preview command" shows the exact FFmpeg command. This helps with debugging and lets you copy it.

---

## 4. Feature catalogue

Each row shows the controls and the FFmpeg mechanism behind them. **P** is the phase (section 7).

### 4.1 Inspect
| Feature | Controls | Mechanism | P |
|---|---|---|---|
| File info | Read-only panel: container, duration, size, bitrate; per stream: codec, resolution, fps, pixel format, HDR flag, channels, sample rate, language | `ffprobe -print_format json -show_format -show_streams -show_chapters` | 1 |
| Thumbnail scrub strip | none (automatic) | one-time `fps=1/N,scale=160:-1` frames, cached | 1 |

### 4.2 Clips
| Feature | Controls | Mechanism | P |
|---|---|---|---|
| Single clip | IN/OUT from player or typed timecodes; **Fast (no re-encode)** or **Frame-accurate (re-encode)** | Fast: `-ss IN -to OUT -c copy` (cuts snap to keyframes). Accurate: re-encode. | 1 |
| Multiple clips | "Add range" list; export each separately or join them into one file | loop of the above; joining uses the concat demuxer | 1 |
| Split evenly | every N seconds, or into N equal parts | `-f segment -segment_time N` | 2 |
| Split at chapters / scene changes | checkbox list of detected points | chapters from ffprobe; scenes from `select='gt(scene,0.4)'` | 3 |
| Remove a section | IN/OUT then "Cut out" | export the two sides and concat them | 2 |
| Join other files | add files, reorder, join | concat demuxer (same codecs) or concat filter (re-encode) | 2 |

### 4.3 Screenshots
| Feature | Controls | Mechanism | P |
|---|---|---|---|
| Current frame | "Snapshot" button or `S` key | `-ss T -frames:v 1` | 1 |
| Every N seconds / N evenly spaced | interval or count; format PNG/JPG/WebP; quality; size | `fps=` / `select` filter | 1 |
| At scene changes | sensitivity slider | `select='gt(scene,X)'` | 3 |
| Animated GIF / WebP | range, fps, width, loop | two-pass `palettegen` + `paletteuse` | 2 |

### 4.4 Contact sheet
| Controls | Mechanism | P |
|---|---|---|
| Columns × rows (for example 4×5), thumbnail width, gap, background colour, timestamp on each tile (on/off, corner, font size), header with filename, duration, resolution, size and codec (on/off), output JPG/PNG | pick N evenly spaced frames → `scale` → `drawtext` timestamp → `tile=CxR:padding:margin` → `pad` and `drawtext` for the header | 1 |

### 4.5 Resolution, format and geometry
| Feature | Controls | Mechanism | P |
|---|---|---|---|
| Resize | presets (4K, 1440p, 1080p, 720p, 480p, custom); keep aspect ratio; fit mode: scale / letterbox / crop to fill | `scale`, `pad`, `crop` | 1 |
| Container / codec | MP4, MOV, MKV, WebM; H.264, H.265, AV1, VP9, ProRes; quality slider (CRF) or target bitrate; encoder speed preset | `-c:v` with `-crf`/`-b:v`, `-preset` | 1 |
| Hardware encoding | toggle (auto-detects what the machine supports) | `h264_videotoolbox`, `*_nvenc`, `*_qsv`, `*_amf` | 3 |
| Frame rate | 24/25/30/50/60/custom | `fps=` | 2 |
| Crop | drag a rectangle on the preview, or enter numbers; "auto-detect black bars" | `crop`, `cropdetect` | 2 |
| Rotate / flip | 90° buttons, horizontal/vertical flip | `transpose`, `hflip`, `vflip` (or a metadata-only rotate) | 2 |
| Social presets | YouTube, Instagram Reel 9:16, Square 1:1, WhatsApp (<16 MB), Email | bundles of the settings above | 3 |

### 4.6 Subtitles
| Feature | Controls | Mechanism | P |
|---|---|---|---|
| Add soft subtitles | pick .srt/.ass/.vtt; language; set as default | mux as `mov_text` (MP4) or copy (MKV) | 2 |
| Burn in subtitles | pick file or an existing track; font, size, colour, outline, position | `subtitles=` filter with `force_style` | 2 |
| Extract subtitle track | pick track; save as SRT/ASS/VTT | `-map 0:s:N` | 2 |
| Auto-generate | language (or auto), model size, review and edit before saving | whisper.cpp → SRT → editable table → mux or burn | 3 |
| Simple subtitle editor | table of start, end and text; shift all by ±N ms | in-app; writes SRT | 3 |

### 4.7 Audio
| Feature | Controls | Mechanism | P |
|---|---|---|---|
| Extract audio | MP3/AAC/WAV/FLAC/Opus, bitrate | `-vn -c:a …` | 1 |
| Remove audio | button | `-an` | 1 |
| Replace / add track | pick a file, offset, mix or replace | `-map`, `amix` | 2 |
| Volume / normalise | gain in dB; "normalise loudness" (−14 LUFS, −16, −23) | `volume`, `loudnorm` (two-pass) | 2 |
| Fade in/out | durations | `afade` | 2 |
| Choose / reorder tracks | checkboxes and language tags | `-map`, `-metadata:s:a` | 2 |

### 4.8 Overlay and text
| Feature | Controls | Mechanism | P |
|---|---|---|---|
| Image watermark | file, corner or x/y, scale, opacity, time range | `overlay`, `colorchannelmixer=aa=` | 2 |
| Text overlay / title | text, font, size, colour, box, position, time range | `drawtext` | 2 |
| Burned-in timecode | toggle, position | `drawtext=timecode=` | 2 |
| Blur / pixelate a region | drag a rectangle, time range | `crop` + `boxblur` + `overlay` | 3 |

### 4.9 Effects and fixes
| Feature | Controls | Mechanism | P |
|---|---|---|---|
| Speed | 0.25× to 4×; keep audio pitch | `setpts`, chained `atempo` | 2 |
| Reverse | button (warns on long files because it uses a lot of memory) | `reverse`, `areverse` | 3 |
| Video fade in/out | durations | `fade` | 2 |
| Brightness / contrast / saturation | sliders with a live still preview | `eq` | 3 |
| Deinterlace | auto / on | `bwdif` / `yadif` | 3 |
| Denoise | low/medium/high | `hqdn3d` | 3 |
| Stabilise | strength | two-pass `vidstabdetect` / `vidstabtransform` | 3 |
| HDR → SDR | toggle (shown only when the source is HDR) | `zscale` + `tonemap` | 3 |

### 4.10 Compress and metadata
| Feature | Controls | Mechanism | P |
|---|---|---|---|
| Compress to target size | "Make it under ___ MB" | compute the bitrate from the duration, then two-pass encode | 2 |
| Quick compress | Low/Medium/High quality slider with an estimated size | CRF presets | 1 |
| Edit metadata | title, date, comment; strip all metadata (privacy) | `-metadata`, `-map_metadata -1` | 3 |
| Chapters | add, edit, remove | FFMETADATA file | 3 |

### 4.11 Workflow
| Feature | Description | P |
|---|---|---|
| Job queue | sequential runs, progress, ETA, cancel, retry, open the output | 1 |
| Chained operations ("recipe") | for example resize → burn subtitles → watermark → compress, as one filter graph and one encode | 3 |
| Save recipe as preset | reuse it on any file | 3 |
| Batch | apply one recipe to a folder of files | 3 |
| Drag and drop | drop a file on the window to open it | 1 |

---

## 5. Architecture

```
React UI (forms, player, queue)
   │  builds
   ▼
Operation objects   ── e.g. { type:"clip", in:12.04, out:45.5, mode:"accurate" }
   │  pure TS function, unit tested
   ▼
Command builder  →  string[] FFmpeg arguments (never shell strings)
   │
   ▼
Job runner (Tauri sidecar)  →  spawns ffmpeg with `-progress pipe:1 -nostats`
   │  parses out_time_ms → % and ETA; supports kill on cancel
   ▼
Output files  →  ffprobe check  →  queue shows ✓ / ✗ with stderr tail
```

Key rules:
1. **The command builder is a pure function.** Operation in, argument array out. It is the heart of the app, so it gets the most tests.
2. **Pass arguments as an array, never as a shell string.** This avoids quoting bugs with spaces and apostrophes in filenames, and avoids injection.
3. **Never overwrite the source.** Outputs go to a chosen folder with a filename pattern such as `{name}_{op}_{n}.{ext}`. If a file already exists, ask or add a suffix.
4. **Chained operations combine into one `-filter_complex`** so the video is encoded only once (better quality and faster).
5. **Rust stays small:** sidecar spawn, kill, file dialogs and "show in folder". Everything else is TypeScript.

---

## 6. Preview player: the main technical risk

The Tauri webview plays only what the operating system's browser engine can play. macOS WebKit handles H.264, HEVC and ProRes but not MKV or VP9 everywhere. Windows WebView2 handles H.264, VP9 and AV1, but HEVC only if the codec is installed. Linux WebKitGTK depends on the installed GStreamer plugins.

**Approach:** on open, check the codec and container. If they will not play, create a low-resolution H.264 MP4 **preview proxy** in the background (fast preset). Timecodes still map 1:1 to the original. Show "Preparing preview…" with progress.

**Spike this first (Phase 0).** If it does not work well, switch to Electron (its Chromium plays more formats) or embed mpv.

---

## 7. Phased delivery

| Phase | Scope | Done when |
|---|---|---|
| **0. Spike** (2–3 days) | Tauri app opens a file, runs ffprobe, plays it (with a proxy fallback), runs one FFmpeg job with live progress and cancel | an MKV and an iPhone HEVC .mov both preview and export a clip on your main OS |
| **1. MVP (trim)** | Inspect, player with IN/OUT, clips (fast and precise, multiple ranges, join), job queue, drag and drop. *Moved to Phase 2: screenshots, contact sheet, resize/format, quick compress, extract/remove audio.* | you can trim clips from any of your videos without a terminal |
| **2. Core editing** ✅ | *Built: screenshots, contact sheet, resize/format, compress to target size, audio tools, subtitles, speed, fades, crop (with detection), rotate/flip, fps, GIF, split helpers, remove section. Moved to Phase 3: overlays and text, joining other files.* Subtitles (soft, burned, extract), audio tools, overlays and text, speed, fades, crop, rotate, fps, split, join, remove section, GIF, compress to target size | all P2 rows in section 4 pass their checks |
| **3. Power** | Whisper auto-subtitles and editor, scene detection, recipes, presets, batch, hardware encode, effects, HDR, metadata, chapters, region blur | one recipe runs over a 20-file folder without supervision |
| **4. Ship** | Code signing (Apple notarisation, Windows certificate), auto-update, crash log, FFmpeg licence decision, installers | a clean machine installs and runs the app with no warnings |

Rough effort with Claude Code doing most of the build: Phase 0–1 in about 1–2 weeks of evenings, Phase 2 in about 2 weeks, Phase 3 in about 3 weeks. Signing and notarisation often take longer than you expect.

---

## 8. Testing

- **Command builder unit tests (Vitest):** golden tests. Each operation maps to an expected argument array. This catches most bugs cheaply.
- **Output integration tests:** a folder of small sample files (H.264 MP4, HEVC MOV, VP9 MKV, a file with no audio, a file with subtitles, a vertical phone video, HDR). Run each operation and check the result with ffprobe (duration ±1 frame, resolution, codec, stream count, subtitle presence).
- **UI smoke test (Playwright):** open a file → set IN/OUT → export → the queue shows ✓.
- **Edge cases:** filenames with spaces, quotes and Unicode; variable-frame-rate phone video; files with no audio; very long files (2 hours or more); a full disk; cancelling halfway (the partial file gets deleted).

---

## 9. Decisions needed from you

1. **Target OS:** macOS only first, or all three? This affects the preview risk and the signing work.
2. **Audience:** just you, or distributed or sold? This decides the FFmpeg GPL/LGPL question and how much signing and update work is needed.
3. **Scope check:** confirm the "single-file workbench, not a multi-track editor" boundary.
4. **Top 5 tasks:** which five things will you actually do most? Phase 1 should be shaped around them, not around the full catalogue.
5. **Where it lives:** a new repo, or `apps/` in the monorepo? A Tauri app has its own build toolchain, so I lean toward a separate repo.
