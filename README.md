# Video Toolbox

A personal macOS app for trimming video files. Open a video, mark IN and OUT points, add as many clips as you need, and export them as separate files or join them into one. FFmpeg does the work.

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
- **Job queue** with progress, time left, cancel and Show in Finder. Existing files are never overwritten: new outputs get ` (2)`, ` (3)`...

Outputs are named `<original>_<start>-<end>.<ext>` (for example `Holiday_01m12s-01m45s.mov`), or `<original>_trimmed.<ext>` for joins. They're saved next to the original unless you choose another folder.

### Keyboard

| Key | Action |
|---|---|
| Space | Play / pause |
| ← / → | Back / forward 1 frame |
| Shift + ← / → | Back / forward 1 second |
| I / O | Set IN / OUT at the playhead |
| Enter | Add clip |
| Home / End | Go to start / end |
| ⌘O | Open file |

## Install

You need FFmpeg from Homebrew:

```bash
brew install ffmpeg
```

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
- Not tested yet on a real Mac by a person. CI builds and runs the test suite on macOS, but the UI has only been checked in a browser with a mocked native layer.
