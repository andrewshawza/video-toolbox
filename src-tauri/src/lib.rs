//! Thin native layer: locate FFmpeg, run ffprobe, run FFmpeg jobs with
//! progress events and cancellation. All command building lives in the
//! TypeScript front end (src/lib/commands.ts).

use std::collections::{HashMap, HashSet, VecDeque};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
struct Jobs {
    running: Arc<Mutex<HashMap<String, Child>>>,
    cancelled: Arc<Mutex<HashSet<String>>>,
}

#[derive(Serialize)]
struct Tools {
    ffmpeg: String,
    ffprobe: String,
    version: String,
    /// Optional filters this build has (drawtext, subtitles).
    filters: Vec<String>,
}

#[derive(Clone, Serialize)]
struct Progress {
    id: String,
    seconds: f64,
}

#[derive(Clone, Serialize)]
struct Done {
    id: String,
    ok: bool,
    cancelled: bool,
    error: Option<String>,
}

#[derive(Serialize)]
struct ProxyLocation {
    path: String,
    exists: bool,
}

/// Apps launched from Finder do not inherit the shell PATH, so check the
/// Homebrew and MacPorts locations before PATH.
fn find_tool(name: &str) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = vec![
        // Homebrew's ffmpeg-full is keg-only and has drawtext and libass.
        "/opt/homebrew/opt/ffmpeg-full/bin".into(),
        "/usr/local/opt/ffmpeg-full/bin".into(),
        "/opt/homebrew/bin".into(),
        "/usr/local/bin".into(),
        "/opt/local/bin".into(),
    ];
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    dirs.into_iter().map(|d| d.join(name)).find(|p| p.is_file())
}

fn tool(name: &str) -> Result<PathBuf, String> {
    find_tool(name).ok_or_else(|| format!("{name} not found. Install it with: brew install ffmpeg"))
}

#[tauri::command]
fn tools_status() -> Result<Tools, String> {
    let ffmpeg = tool("ffmpeg")?;
    let ffprobe = tool("ffprobe")?;
    let out = Command::new(&ffmpeg)
        .arg("-version")
        .output()
        .map_err(|e| e.to_string())?;
    let version = String::from_utf8_lossy(&out.stdout)
        .lines()
        .next()
        .unwrap_or("")
        .to_string();
    let listed = Command::new(&ffmpeg)
        .args(["-hide_banner", "-filters"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    let filters = available_filters(&listed, &["drawtext", "subtitles"]);
    Ok(Tools {
        ffmpeg: ffmpeg.display().to_string(),
        ffprobe: ffprobe.display().to_string(),
        version,
        filters,
    })
}

/// Which of `wanted` appear in `ffmpeg -filters` output ("<flags> <name> <io> <desc>").
fn available_filters(listing: &str, wanted: &[&str]) -> Vec<String> {
    let names: Vec<&str> = listing.lines().filter_map(|l| l.split_whitespace().nth(1)).collect();
    wanted.iter().filter(|w| names.contains(w)).map(|w| w.to_string()).collect()
}

/// Runs ffprobe with the given arguments and returns stdout.
#[tauri::command]
async fn ffprobe(args: Vec<String>) -> Result<String, String> {
    let ffprobe = tool("ffprobe")?;
    tauri::async_runtime::spawn_blocking(move || {
        let out = Command::new(ffprobe)
            .args(&args)
            .stdin(Stdio::null())
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).to_string())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Starts FFmpeg and returns at once. Emits `job-progress` while it runs and
/// one `job-done` at the end. On failure or cancel, deletes `output`.
#[tauri::command]
fn run_job(
    app: AppHandle,
    jobs: State<Jobs>,
    id: String,
    args: Vec<String>,
    output: Option<String>,
) -> Result<(), String> {
    let ffmpeg = tool("ffmpeg")?;
    let mut child = Command::new(ffmpeg)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;
    jobs.running.lock().unwrap().insert(id.clone(), child);

    // Keep the last lines of stderr for the error message.
    let stderr_tail = Arc::new(Mutex::new(VecDeque::<String>::new()));
    let tail = stderr_tail.clone();
    let stderr_thread = std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let mut t = tail.lock().unwrap();
            t.push_back(line);
            if t.len() > 12 {
                t.pop_front();
            }
        }
    });

    let running = jobs.running.clone();
    let cancelled = jobs.cancelled.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(us) = line.strip_prefix("out_time_us=")
                && let Ok(us) = us.trim().parse::<f64>()
            {
                let _ = app.emit("job-progress", Progress { id: id.clone(), seconds: us / 1_000_000.0 });
            }
        }
        let _ = stderr_thread.join();
        let status = running
            .lock()
            .unwrap()
            .remove(&id)
            .and_then(|mut c| c.wait().ok());
        let was_cancelled = cancelled.lock().unwrap().remove(&id);
        let ok = !was_cancelled && status.map(|s| s.success()).unwrap_or(false);
        if !ok && let Some(out) = &output {
            let _ = std::fs::remove_file(out);
        }
        let error = if ok || was_cancelled {
            None
        } else {
            let t = stderr_tail.lock().unwrap();
            Some(if t.is_empty() {
                "FFmpeg exited with an error".to_string()
            } else {
                t.iter().cloned().collect::<Vec<_>>().join("\n")
            })
        };
        let _ = app.emit("job-done", Done { id, ok, cancelled: was_cancelled, error });
    });
    Ok(())
}

#[tauri::command]
fn cancel_job(jobs: State<Jobs>, id: String) {
    if let Some(child) = jobs.running.lock().unwrap().get_mut(&id) {
        jobs.cancelled.lock().unwrap().insert(id);
        let _ = child.kill();
    }
}

/// Returns `path`, or `name (2).ext`, `name (3).ext`... if it already exists.
#[tauri::command]
fn unique_path(path: String) -> String {
    let p = Path::new(&path);
    if !p.exists() {
        return path;
    }
    let parent = p.parent().unwrap_or(Path::new(""));
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("output");
    let ext = p.extension().and_then(|s| s.to_str());
    (2..)
        .map(|n| {
            let name = match ext {
                Some(e) => format!("{stem} ({n}).{e}"),
                None => format!("{stem} ({n})"),
            };
            parent.join(name)
        })
        .find(|c| !c.exists())
        .unwrap()
        .display()
        .to_string()
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Where the preview proxy for `source` lives. Keyed on path, size and
/// modification time, so an edited source gets a new proxy.
#[tauri::command]
fn proxy_path(app: AppHandle, source: String) -> Result<ProxyLocation, String> {
    let meta = std::fs::metadata(&source).map_err(|e| e.to_string())?;
    let mut h = DefaultHasher::new();
    source.hash(&mut h);
    meta.len().hash(&mut h);
    meta.modified().ok().hash(&mut h);
    let dir = cache_dir(&app)?.join("proxies");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{:016x}.mp4", h.finish()));
    Ok(ProxyLocation { exists: path.is_file(), path: path.display().to_string() })
}

/// Writes a small text file (for example an FFmpeg concat list) to the
/// cache folder and returns its path.
#[tauri::command]
fn write_temp_file(app: AppHandle, name: String, contents: String) -> Result<String, String> {
    let safe: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' })
        .collect();
    let path = cache_dir(&app)?.join(safe);
    std::fs::write(&path, contents).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

/// Runs FFmpeg to completion and returns stderr (for analysis filters such
/// as cropdetect, which report on stderr). Fails only if FFmpeg can't start.
#[tauri::command]
async fn ffmpeg_output(args: Vec<String>) -> Result<String, String> {
    let ffmpeg = tool("ffmpeg")?;
    tauri::async_runtime::spawn_blocking(move || {
        let out = Command::new(ffmpeg)
            .args(&args)
            .stdin(Stdio::null())
            .output()
            .map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&out.stderr).to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A font file for drawtext (contact sheet labels). macOS first.
#[tauri::command]
fn font_path() -> Option<String> {
    [
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/SFNS.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/Library/Fonts/Arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    .iter()
    .find(|p| Path::new(p).is_file())
    .map(|p| p.to_string())
}

/// Copies a file into the cache folder under a safe name, so filter
/// options (subtitles=filename=...) never need path escaping.
#[tauri::command]
fn copy_to_temp(app: AppHandle, source: String, name: String) -> Result<String, String> {
    let safe: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' })
        .collect();
    let path = cache_dir(&app)?.join(safe);
    std::fs::copy(&source, &path).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

/// Creates a new folder at `path`, or `path (2)`... if it exists.
#[tauri::command]
fn make_dir(path: String) -> Result<String, String> {
    let dir = unique_path(path);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Jobs::default())
        .invoke_handler(tauri::generate_handler![
            tools_status,
            ffprobe,
            run_job,
            cancel_job,
            unique_path,
            proxy_path,
            write_temp_file,
            ffmpeg_output,
            font_path,
            copy_to_temp,
            make_dir
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::available_filters;

    #[test]
    fn finds_filters_in_listing() {
        let listing = "Filters:\n  T.. = Timeline support\n ------\n T.C drawtext          V->V       Draw text.\n ... scale             V->V       Scale.\n";
        assert_eq!(available_filters(listing, &["drawtext", "subtitles"]), vec!["drawtext"]);
    }
}
