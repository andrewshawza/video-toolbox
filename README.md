# Video Toolbox

A personal macOS app for everyday video jobs: trimming clips, saving frames, contact sheets, resizing and compressing, audio, subtitles and GIFs. Open a video, pick a tab, press the button. FFmpeg does the work.

Built with Tauri 2 (Rust), React and TypeScript. See [docs/PLAN.md](docs/PLAN.md) for the full feature plan and roadmap.

## What it does

- **Open** any video by dragging it onto the window or pressing ⌘O (MP4, MOV, MKV, WebM, AVI, MTS and more).
- **Preview** with frame stepping. Formats that macOS can't play (MKV, VP9, Opus audio...) get a low-resolution preview copy automatically. Exports always use the original file.
- **Mark clips** by dragging the IN/OUT markers on the timeline (the video follows the marker so you see the frame), with the keyboard, or in the timecode blocks (HH : MM : SS . mmm). Each block saves as you type, and ↑/↓ or the scroll wheel change it (Shift = ×10). ±1 frame buttons sit next to IN and OUT.
- **Zoom the timeline** from the whole video down to about 0.4 ms per pixel: scroll or pinch over it to zoom, scroll sideways or Shift+scroll to pan, or use the zoom slider, **Fit** and **Zoom to IN–OUT**. Frame lines appear when you're zoomed in far enough. Drag clip edges to adjust saved clips; hold Shift while dragging for 10× finer movement.
- **Two export modes:**
  - **Fast:** stream copy, so no quality loss, and it takes seconds. The cut starts at the nearest keyframe before IN, and the app shows you exactly where that will be.
  - **Precise:** frame-exact. Re-encodes to high-quality H.264 MP4 (CRF 18), so it takes longer.
- **Join** several clips into one file, for example to cut out the boring middle bits.
- **Quick split** (Trim tab): cut out IN–OUT and keep the rest joined, split every N seconds, split into N equal parts, or split by chapters.
- **Shots:** save the current frame (press **S**), or a series of frames (N evenly spaced, or one every N seconds) into a folder. PNG, JPG or WebP, at the original size or scaled.
- **Sheet:** a contact sheet: a grid of up to 10×10 frames with timestamps and a header (file name, length, size, codec), from the whole video or IN–OUT.
- **Convert:** resize (4K down to 360p, vertical 1080×1920, square, or custom with bars/crop/stretch), frame rate, rotate and flip, crop with **Detect black bars**, speed 0.25×–4× (audio pitch kept), fade in/out, normalise or remove audio, change volume. Formats: MP4 H.264, MP4 HEVC, MOV ProRes, WebM VP9. Quality presets, or **target size in MB** (two-pass encode, for example to fit an email limit).
- **Audio:** save the audio as MP3, M4A, WAV or FLAC (whole video or IN–OUT); normalise loudness (−14, −16 or −23 LUFS); replace the sound with another file or mix it in; remove audio. The picture is copied, not re-encoded.
- **Subs:** add an .srt/.ass/.vtt file as a switchable track (no re-encode), burn subtitles into the picture (size, colour, position, dark box), or save the video's own text subtitle tracks as SRT, ASS or VTT.
- **GIF:** from IN–OUT or the whole video, with width and frame rate, using a two-pass palette so it looks good.
- **Job queue** with progress, time left, cancel and Show in Finder. Existing files are never overwritten: new outputs get ` (2)`, ` (3)`...

Outputs are named `<original>_<what>.<ext>`: for example `Holiday_01m12s-01m45s.mov` for a clip, `Holiday_trimmed.mov` for a join, `Holiday_720p_16MB.mp4`, `Holiday_contact-sheet.jpg`, `Holiday_frame_00m10s500.png`. They're saved next to the original unless you choose another folder with **Save to** above the tabs.

### Keyboard

| Key | Action |
|---|---|
| Space | Play / pause |
| ← / → | Back / forward 1 frame |
| Shift + ← / → | Back / forward 1 second |
| I / O | Set IN / OUT at the playhead |
| Enter | Add clip |
| S | Save the current frame as PNG |
| Home / End | Go to start / end |
| ⌘O | Open file |

## Install

You need FFmpeg from Homebrew. `ffmpeg-full` is recommended, because plain `ffmpeg` can't draw contact-sheet labels or burn in subtitles:

```bash
brew install ffmpeg-full
```

Plain `brew install ffmpeg` also works for everything else.

### Option A: build it yourself (recommended)

You need Node 20+ and Rust. To install Rust: `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`

```bash
npm install
```

```bash
npm run tauri build
```

The app is at `src-tauri/target/release/bundle/macos/Video Toolbox.app`. Drag it to Applications.

### Option B: download the build from GitHub Actions

Every push builds a DMG. Open the repo's **Actions** tab, then the latest run, then download **Video-Toolbox-macOS**. The app is ad-hoc signed, not notarised, so macOS will block it after a download. Clear the quarantine flag once:

```bash
xattr -dr com.apple.quarantine "/Applications/Video Toolbox.app"
```

## Develop

```bash
npm run tauri dev
```

```bash
npm test
```

`npm test` runs unit tests and an integration suite that puts every command builder's output through real FFmpeg and checks the result with ffprobe. The suite skips itself when FFmpeg isn't installed.

There is also a browser UI smoke test that uses a mocked Tauri layer (`tests/e2e/`). It needs Playwright; see the header of `tests/e2e/smoke.mjs`.

### How it fits together

```
React UI ──► src/lib/commands.ts (pure: operation → FFmpeg argument array)
         ──► src-tauri/src/lib.rs (find FFmpeg, run it, stream progress, cancel)
```

- All FFmpeg arguments are built in `src/lib/commands.ts` as arrays, never shell strings, so filenames with spaces and quotes are safe. This file has the most tests.
- The Rust layer is deliberately small. It looks for `ffmpeg` in `/opt/homebrew/bin` and `/usr/local/bin` before `PATH`, because apps launched from Finder don't get your shell's PATH.
- If a job fails or is cancelled, its partial output file is deleted.

## Known limits

- **Fast mode starts early** when IN isn't on a keyframe, and the app tells you by how much. Fast **joins** can also carry a few extra frames at each join point. Use Precise when that matters.
- **Precise mode** writes H.264 MP4 and drops subtitle tracks. HDR sources aren't tone-mapped, so colours may look washed out. Fast mode keeps HDR and subtitles.
- **Precise join** uses the first audio track only.
- **Milliseconds vs frames:** you can set any millisecond, but a cut can only land on a whole frame (every ~42 ms at 24 fps). Use the ±1 frame buttons to step through what actually changes.
- **Contact-sheet labels and burned-in subtitles** need FFmpeg with text support (freetype and libass). Homebrew's plain `ffmpeg` doesn't have them; `brew install ffmpeg-full` does, and the app uses it automatically when it's installed. Everything else works with plain `ffmpeg`. The app tells you if a feature needs `ffmpeg-full`.
- **Convert** keeps the first audio track only and drops subtitle tracks (add them back on the Subs tab). **Two-pass target size** aims for the size and usually lands within a few percent.
- Picture-based subtitles (Blu-ray PGS, DVD) can't be saved as text or burned in yet.
- Not tested yet on a real Mac by a person. CI builds and runs the test suite on macOS, but the UI has only been checked in a browser with a mocked native layer.
