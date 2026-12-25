mod dinput;

use chrono::Utc;
use serde::Serialize;
use std::collections::HashSet;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;
use tauri_plugin_dialog::DialogExt;

const KNOWN_CHANNELS: [&str; 4] = ["LIVE", "PTU", "EPTU", "HOTFIX"];

const RESERVED_WIN_NAMES: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredInstall {
    pub root_path: String,
    pub label: String,
    pub channels: Vec<String>,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedGameXml {
    pub file_name: String,
    pub rel_path: String,
    pub source_type: String,
    pub channel: String,
    pub xml_text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_modified: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveActiveResult {
    pub backup_file_name: Option<String>,
}

fn normalize_channel(channel: &str) -> Result<String, String> {
    let upper = channel.trim().to_uppercase();
    if KNOWN_CHANNELS.contains(&upper.as_str()) {
        Ok(upper)
    } else {
        Err(format!(
            "Unsupported Star Citizen channel '{}'. Expected one of: {}",
            channel,
            KNOWN_CHANNELS.join(", ")
        ))
    }
}

fn normalize_dedup_key(path: &Path) -> String {
    let raw = path.to_string_lossy().replace('/', "\\");
    raw.trim_end_matches('\\').to_lowercase()
}

fn detect_channels(root: &Path) -> Vec<String> {
    let mut channels = Vec::new();
    for ch in KNOWN_CHANNELS {
        if root.join(ch).is_dir() {
            channels.push(ch.to_string());
        }
    }

    if !channels.is_empty() {
        return channels;
    }

    if let Some(name) = root.file_name().and_then(|n| n.to_str()) {
        let upper = name.to_uppercase();
        if KNOWN_CHANNELS.contains(&upper.as_str()) {
            channels.push(upper);
            return channels;
        }
    }

    if root.join("Profiles").is_dir() || root.join("Controls").is_dir() || root.join("user").is_dir()
    {
        channels.push("LIVE".to_string());
    }

    channels
}

fn build_install_label(root: &Path) -> String {
    let path_str = root.to_string_lossy().to_string();
    if let Some(name) = root.file_name().and_then(|n| n.to_str()) {
        if let Some(parent) = root
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
        {
            return format!("{parent}\\{name}");
        }
        return name.to_string();
    }
    path_str
}

fn try_add_install(
    candidate: PathBuf,
    source: &str,
    seen: &mut HashSet<String>,
    out: &mut Vec<DiscoveredInstall>,
) {
    if !candidate.is_dir() {
        return;
    }

    let resolved = if candidate.join("StarCitizen").is_dir() && detect_channels(&candidate).is_empty()
    {
        candidate.join("StarCitizen")
    } else {
        candidate
    };

    let channels = detect_channels(&resolved);
    if channels.is_empty() {
        return;
    }

    let key = normalize_dedup_key(&resolved);
    if !seen.insert(key) {
        return;
    }

    out.push(DiscoveredInstall {
        root_path: resolved.to_string_lossy().to_string(),
        label: build_install_label(&resolved),
        channels,
        source: source.to_string(),
    });
}

fn collect_paths_from_json_value(value: &serde_json::Value, out: &mut Vec<PathBuf>) {
    match value {
        serde_json::Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.len() >= 3
                && (trimmed.contains("StarCitizen")
                    || trimmed.contains("Roberts Space Industries")
                    || trimmed.chars().nth(1) == Some(':'))
            {
                let p = PathBuf::from(trimmed);
                if p.is_dir() {
                    out.push(p.clone());
                    let sc_child = p.join("StarCitizen");
                    if sc_child.is_dir() {
                        out.push(sc_child);
                    }
                }
            }
        }
        serde_json::Value::Array(items) => {
            for item in items {
                collect_paths_from_json_value(item, out);
            }
        }
        serde_json::Value::Object(map) => {
            for (k, v) in map {
                let key_lower = k.to_lowercase();
                if key_lower.contains("library")
                    || key_lower.contains("install")
                    || key_lower.contains("folder")
                    || key_lower.contains("path")
                    || key_lower.contains("dir")
                {
                    collect_paths_from_json_value(v, out);
                } else if v.is_object() || v.is_array() {
                    collect_paths_from_json_value(v, out);
                }
            }
        }
        _ => {}
    }
}

fn scan_rsi_launcher_settings(seen: &mut HashSet<String>, out: &mut Vec<DiscoveredInstall>) {
    let Ok(appdata) = env::var("APPDATA") else {
        return;
    };
    let rsi_dir = PathBuf::from(appdata).join("rsilauncher");
    if !rsi_dir.is_dir() {
        return;
    }

    let candidate_json_files = [
        rsi_dir.join("settings.json"),
        rsi_dir.join("config.json"),
        rsi_dir.join("Preferences"),
    ];

    for file_path in candidate_json_files {
        if let Ok(text) = fs::read_to_string(&file_path) {
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) {
                let mut found = Vec::new();
                collect_paths_from_json_value(&json, &mut found);
                for path in found {
                    try_add_install(path, "rsi_launcher", seen, out);
                }
            }
        }
    }
}

fn resolve_client_zero(
    root: &Path,
    channel: &str,
    create_missing: bool,
) -> Result<PathBuf, String> {
    if !root.is_dir() {
        return Err(format!(
            "Star Citizen folder does not exist: {}",
            root.to_string_lossy()
        ));
    }

    // Case A: User pointed directly to `user/client/0`
    if root.join("Profiles").is_dir() || root.join("Controls").is_dir() {
        return Ok(root.to_path_buf());
    }

    // Case B: User pointed directly to a channel directory (e.g. `LIVE`, `PTU`)
    let folder_matches_channel = root
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case(channel))
        .unwrap_or(false);

    let candidate = if root.join("user").is_dir() || folder_matches_channel {
        root.join("user").join("client").join("0")
    } else {
        // Case C: Standard `StarCitizen` root directory containing `LIVE`, `PTU`, etc.
        let channel_dir = root.join(channel);
        if !channel_dir.is_dir() && !create_missing {
            return Err(format!(
                "Could not locate channel '{}' inside '{}'.",
                channel,
                root.to_string_lossy()
            ));
        }
        channel_dir.join("user").join("client").join("0")
    };

    if create_missing {
        fs::create_dir_all(&candidate).map_err(|e| {
            format!(
                "Failed to create directory '{}': {e}",
                candidate.to_string_lossy()
            )
        })?;
        Ok(candidate)
    } else if candidate.is_dir() {
        Ok(candidate)
    } else {
        Err(format!(
            "Could not locate '{}/user/client/0' inside '{}'.",
            channel,
            root.to_string_lossy()
        ))
    }
}

fn validate_mapping_filename(file_name: &str) -> Result<String, String> {
    let trimmed = file_name.trim();
    if trimmed.is_empty() {
        return Err("Mapping filename cannot be empty.".to_string());
    }
    if trimmed != file_name {
        return Err("Mapping filename cannot have leading or trailing whitespace.".to_string());
    }
    if trimmed.len() > 180 {
        return Err("Mapping filename is too long (maximum 180 characters).".to_string());
    }
    if trimmed.ends_with('.') || trimmed.starts_with('.') {
        return Err("Mapping filename cannot start or end with a dot.".to_string());
    }
    if trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains(':')
        || trimmed.contains('*')
        || trimmed.contains('?')
        || trimmed.contains('"')
        || trimmed.contains('<')
        || trimmed.contains('>')
        || trimmed.contains('|')
        || trimmed.chars().any(|c| (c as u32) < 0x20)
    {
        return Err(
            "Mapping filename contains invalid path characters or traversal sequences.".to_string(),
        );
    }

    let lower = trimmed.to_lowercase();
    if !lower.ends_with(".xml") || lower.len() <= 4 {
        return Err("Mapping filename must end with '.xml'.".to_string());
    }
    if lower == "actionmaps.xml" {
        return Err(
            "Refusing to overwrite 'actionmaps.xml' via mapping export; use Save Active ActionMaps instead."
                .to_string(),
        );
    }

    let stem = trimmed.split('.').next().unwrap_or("").to_uppercase();
    if RESERVED_WIN_NAMES.contains(&stem.as_str()) {
        return Err(format!(
            "Mapping filename '{}' uses a reserved Windows device name.",
            trimmed
        ));
    }

    Ok(trimmed.to_string())
}

fn file_mtime_ms(path: &Path) -> Option<u64> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?;
    let duration = modified.duration_since(UNIX_EPOCH).ok()?;
    Some(duration.as_millis() as u64)
}

#[tauri::command]
fn discover_sc_installs() -> Vec<DiscoveredInstall> {
    let mut seen = HashSet::new();
    let mut installs = Vec::new();

    // 1. Explicit environment overrides
    for env_key in ["SC_ROOT", "STAR_CITIZEN_ROOT"] {
        if let Ok(val) = env::var(env_key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                try_add_install(PathBuf::from(trimmed), "env", &mut seen, &mut installs);
            }
        }
    }

    // 2. RSI Launcher config in %APPDATA%\rsilauncher
    scan_rsi_launcher_settings(&mut seen, &mut installs);

    // 3. Standard drive scan across C: .. Z:
    let relative_candidates = [
        "Roberts Space Industries\\StarCitizen",
        "Program Files\\Roberts Space Industries\\StarCitizen",
        "Program Files (x86)\\Roberts Space Industries\\StarCitizen",
        "Games\\Roberts Space Industries\\StarCitizen",
        "Games\\StarCitizen",
        "StarCitizen",
    ];

    for drive in b'C'..=b'Z' {
        let drive_root = format!("{}:\\", drive as char);
        let drive_path = Path::new(&drive_root);
        if !drive_path.exists() {
            continue;
        }
        for rel in relative_candidates {
            let candidate = drive_path.join(rel);
            try_add_install(candidate, "drive_scan", &mut seen, &mut installs);
        }
    }

    installs
}

#[tauri::command]
fn inspect_sc_root(root_path: String) -> Result<DiscoveredInstall, String> {
    let trimmed = root_path.trim();
    if trimmed.is_empty() {
        return Err("Folder path cannot be empty.".to_string());
    }
    let path = PathBuf::from(trimmed);
    if !path.is_dir() {
        return Err(format!("Selected folder does not exist: {trimmed}"));
    }

    let mut channels = detect_channels(&path);
    if channels.is_empty() {
        channels.push("LIVE".to_string());
    }

    Ok(DiscoveredInstall {
        root_path: path.to_string_lossy().to_string(),
        label: build_install_label(&path),
        channels,
        source: "custom".to_string(),
    })
}

#[tauri::command]
async fn pick_sc_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Select Star Citizen Installation Folder")
            .blocking_pick_folder()
    })
    .await
    .map_err(|e| format!("Folder picker task failed: {e}"))?;

    match picked {
        Some(file_path) => {
            let path = file_path
                .into_path()
                .map_err(|e| format!("Selected path is not a valid local folder: {e}"))?;
            Ok(Some(path.to_string_lossy().to_string()))
        }
        None => Ok(None),
    }
}

#[tauri::command]
fn scan_sc_channel(root_path: String, channel: String) -> Result<Vec<ScannedGameXml>, String> {
    let norm_channel = normalize_channel(&channel)?;
    let root = PathBuf::from(root_path.trim());
    let zero = match resolve_client_zero(&root, &norm_channel, false) {
        Ok(dir) => dir,
        Err(_) => return Ok(Vec::new()),
    };

    let mut results = Vec::new();

    // 1. Active game file: Profiles/default/actionmaps.xml
    let active_path = zero.join("Profiles").join("default").join("actionmaps.xml");
    if active_path.is_file() {
        if let Ok(xml_text) = fs::read_to_string(&active_path) {
            results.push(ScannedGameXml {
                file_name: "actionmaps.xml".to_string(),
                rel_path: "Profiles/default/actionmaps.xml".to_string(),
                source_type: "active_game".to_string(),
                channel: norm_channel.clone(),
                xml_text,
                last_modified: file_mtime_ms(&active_path),
            });
        }
    }

    // 2. Mapping exports: Controls/Mappings/*.xml
    let mappings_dir = zero.join("Controls").join("Mappings");
    if mappings_dir.is_dir() {
        if let Ok(entries) = fs::read_dir(&mappings_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if !file_name.to_lowercase().ends_with(".xml") {
                    continue;
                }
                if let Ok(xml_text) = fs::read_to_string(&path) {
                    results.push(ScannedGameXml {
                        file_name: file_name.to_string(),
                        rel_path: format!("Controls/Mappings/{file_name}"),
                        source_type: "mapping_export".to_string(),
                        channel: norm_channel.clone(),
                        xml_text,
                        last_modified: file_mtime_ms(&path),
                    });
                }
            }
        }
    }

    results.sort_by(|a, b| {
        let a_active = a.source_type == "active_game";
        let b_active = b.source_type == "active_game";
        if a_active != b_active {
            return if a_active {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Greater
            };
        }
        b.last_modified
            .unwrap_or(0)
            .cmp(&a.last_modified.unwrap_or(0))
            .then_with(|| a.file_name.cmp(&b.file_name))
    });

    Ok(results)
}

#[tauri::command]
fn save_active_actionmaps(
    root_path: String,
    channel: String,
    xml_text: String,
) -> Result<SaveActiveResult, String> {
    let norm_channel = normalize_channel(&channel)?;
    let root = PathBuf::from(root_path.trim());
    let zero = resolve_client_zero(&root, &norm_channel, true)?;
    let def_dir = zero.join("Profiles").join("default");
    fs::create_dir_all(&def_dir).map_err(|e| {
        format!(
            "Failed to create Profiles/default directory '{}': {e}",
            def_dir.to_string_lossy()
        )
    })?;

    let target_path = def_dir.join("actionmaps.xml");
    let mut backup_file_name = None;

    if target_path.is_file() {
        let stamp = Utc::now().format("%Y-%m-%dT%H-%M-%S").to_string();
        let bak_name = format!("actionmaps.xml.{stamp}.bak");
        let bak_path = def_dir.join(&bak_name);
        fs::copy(&target_path, &bak_path).map_err(|e| {
            format!(
                "Failed to create backup '{}' before overwriting actionmaps.xml: {e}",
                bak_path.to_string_lossy()
            )
        })?;
        backup_file_name = Some(bak_name);
    }

    fs::write(&target_path, xml_text.as_bytes()).map_err(|e| {
        format!(
            "Failed to write '{}': {e}",
            target_path.to_string_lossy()
        )
    })?;

    Ok(SaveActiveResult { backup_file_name })
}

#[tauri::command]
fn save_mapping_export(
    root_path: String,
    channel: String,
    file_name: String,
    xml_text: String,
) -> Result<(), String> {
    let norm_channel = normalize_channel(&channel)?;
    let safe_name = validate_mapping_filename(&file_name)?;
    let root = PathBuf::from(root_path.trim());
    let zero = resolve_client_zero(&root, &norm_channel, true)?;
    let mappings_dir = zero.join("Controls").join("Mappings");
    fs::create_dir_all(&mappings_dir).map_err(|e| {
        format!(
            "Failed to create Controls/Mappings directory '{}': {e}",
            mappings_dir.to_string_lossy()
        )
    })?;

    let target_path = mappings_dir.join(&safe_name);
    fs::write(&target_path, xml_text.as_bytes()).map_err(|e| {
        format!(
            "Failed to write mapping export '{}': {e}",
            target_path.to_string_lossy()
        )
    })?;

    Ok(())
}

#[tauri::command]
fn delete_mapping_export(
    root_path: String,
    channel: String,
    file_name: String,
) -> Result<(), String> {
    let norm_channel = normalize_channel(&channel)?;
    let safe_name = validate_mapping_filename(&file_name)?;
    let root = PathBuf::from(root_path.trim());
    let zero = resolve_client_zero(&root, &norm_channel, false)?;
    let target_path = zero.join("Controls").join("Mappings").join(&safe_name);

    if target_path.is_file() {
        fs::remove_file(&target_path).map_err(|e| {
            format!(
                "Failed to delete mapping export '{}': {e}",
                target_path.to_string_lossy()
            )
        })?;
    }

    Ok(())
}

#[tauri::command]
fn open_sc_folder(
    root_path: String,
    channel: String,
    subfolder: Option<String>,
) -> Result<String, String> {
    let root = PathBuf::from(root_path.trim());
    if !root.is_dir() {
        return Err(format!(
            "Star Citizen folder does not exist: {}",
            root.to_string_lossy()
        ));
    }

    let sub = subfolder
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "root".to_string());

    let target = match sub.as_str() {
        "root" => root.clone(),
        "profiles" => {
            let norm_channel = normalize_channel(&channel)?;
            if let Ok(zero) = resolve_client_zero(&root, &norm_channel, false) {
                let p = zero.join("Profiles").join("default");
                if p.is_dir() {
                    p
                } else {
                    zero
                }
            } else {
                root.clone()
            }
        }
        "mappings" => {
            let norm_channel = normalize_channel(&channel)?;
            if let Ok(zero) = resolve_client_zero(&root, &norm_channel, false) {
                let m = zero.join("Controls").join("Mappings");
                if m.is_dir() {
                    m
                } else {
                    zero
                }
            } else {
                root.clone()
            }
        }
        other => {
            return Err(format!(
                "Unsupported subfolder '{other}'. Expected 'root', 'profiles', or 'mappings'."
            ));
        }
    };

    let target_str = target.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&target_str)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer at '{target_str}': {e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&target_str)
            .spawn()
            .map_err(|e| format!("Failed to open Finder at '{target_str}': {e}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&target_str)
            .spawn()
            .map_err(|e| format!("Failed to open file manager at '{target_str}': {e}"))?;
    }

    Ok(target_str)
}

const ALLOWED_EXTERNAL_URL_PREFIX: &str = "https://github.com/ddfrathb/sc-cockpit-studio/";

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with(ALLOWED_EXTERNAL_URL_PREFIX) {
        return Err(
            "Blocked external URL: only official GitHub release URLs are permitted.".to_string(),
        );
    }
    if trimmed.chars().any(|c| {
        c.is_whitespace()
            || matches!(
                c,
                '&' | '|' | ';' | '<' | '>' | '"' | '\'' | '^' | '%' | '`' | '\0'
            )
    }) {
        return Err("Blocked external URL: contains disallowed characters.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", trimmed])
            .spawn()
            .map_err(|e| format!("Failed to open browser for '{trimmed}': {e}"))?;
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = trimmed;
        Err("Opening external URLs natively is only supported on Windows.".to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            discover_sc_installs,
            inspect_sc_root,
            pick_sc_folder,
            scan_sc_channel,
            save_active_actionmaps,
            save_mapping_export,
            delete_mapping_export,
            open_sc_folder,
            open_external_url,
            dinput::poll_native_directinput,
            dinput::refresh_native_directinput,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Star Citizen Cockpit Studio");
}
