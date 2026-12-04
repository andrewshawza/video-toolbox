// Browser stand-in for the Tauri runtime, injected by smoke.mjs. It mimics
// the Rust commands closely enough to drive the UI. It does not run FFmpeg.
(() => {
  const PROBE = window.__FIXTURE_PROBE__;
  const callbacks = {};
  const listeners = {};
  let cbId = 0;
  const emit = (event, payload) =>
    (listeners[event] || []).forEach((h) => callbacks[h]?.({ event, id: 0, payload }));

  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: (cb) => {
      const id = ++cbId;
      callbacks[id] = cb;
      return id;
    },
    unregisterCallback: (id) => delete callbacks[id],
    convertFileSrc: () => "/__fixture/preview.webm",
    invoke: async (cmd, args) => {
      window.__calls__ = [...(window.__calls__ || []), { cmd, args }];
      switch (cmd) {
        case "tools_status":
          return { ffmpeg: "/opt/homebrew/bin/ffmpeg", ffprobe: "/opt/homebrew/bin/ffprobe", version: "ffmpeg version 7.1 Copyright" };
        case "ffprobe":
          if (args.args.includes("-skip_frame")) return "0.000000\n2.000000\n4.000000\n6.000000\n8.000000\n10.000000\n12.000000\n";
          return PROBE;
        case "plugin:dialog|open":
          return args.options?.directory ? "/Users/andrew/Desktop" : "/Users/andrew/Movies/Holiday in Cape Town.mp4";
        case "unique_path":
          return args.path;
        case "proxy_path":
          return { path: "/cache/p.mp4", exists: false };
        case "write_temp_file":
          return "/cache/" + args.name;
        case "run_job": {
          const dur = 5;
          let s = 0;
          const t = setInterval(() => {
            s += 0.5;
            emit("job-progress", { id: args.id, seconds: s });
            if (s >= dur) {
              clearInterval(t);
              emit("job-done", { id: args.id, ok: true, cancelled: false, error: null });
            }
          }, 120);
          return null;
        }
        case "cancel_job":
          emit("job-done", { id: args.id, ok: false, cancelled: true, error: null });
          return null;
        case "plugin:event|listen":
          (listeners[args.event] ||= []).push(args.handler);
          return args.handler;
        case "plugin:event|unlisten":
          return null;
        default:
          return null;
      }
    },
  };
})();
