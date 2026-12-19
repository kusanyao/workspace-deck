mod git;
mod editors;
mod pty;
mod shells;

use std::path::PathBuf;
use tauri::Manager;

fn state_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法获取配置目录: {e}"))?;
    Ok(dir.join("state.json"))
}

#[tauri::command]
fn load_state(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = state_file(&app)?;
    if path.is_file() {
        return std::fs::read_to_string(&path)
            .map(Some)
            .map_err(|e| format!("读取状态失败: {e}"));
    }
    // 兼容旧应用名（com.shaoqing.worktree-deck）下的配置文件
    if let Ok(cfg_dir) = app.path().app_config_dir() {
        if let Some(parent) = cfg_dir.parent() {
            let legacy = parent.join("com.shaoqing.worktree-deck").join("state.json");
            if legacy.is_file() {
                return std::fs::read_to_string(&legacy)
                    .map(Some)
                    .map_err(|e| format!("读取状态失败: {e}"));
            }
        }
    }
    Ok(None)
}

#[tauri::command]
fn save_state(app: tauri::AppHandle, state: String) -> Result<(), String> {
    let path = state_file(&app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    std::fs::write(&path, state).map_err(|e| format!("保存状态失败: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(pty::PtyState::default())
        .invoke_handler(tauri::generate_handler![
            git::resolve_repo,
            git::list_worktrees,
            git::create_worktree_from_remote,
            git::remove_worktree,
            git::scan_workspace_dir,
            git::ensure_dir,
            git::reveal_in_explorer,
            editors::open_in_editor,
            shells::detect_shells,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            load_state,
            save_state,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
