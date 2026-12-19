//! 用外部编辑器打开目录（VS Code / IntelliJ IDEA）：
//! 负责探测编辑器可执行文件位置并以新进程打开目标路径。
use std::path::PathBuf;
use std::process::Command;

use crate::shells::find_in_path;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn vscode_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    // 标准安装位置优先（直接启动 GUI 可执行文件，比 code.cmd 更干净）
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        out.push(
            PathBuf::from(&local)
                .join("Programs")
                .join("Microsoft VS Code")
                .join("Code.exe"),
        );
    }
    for base in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Ok(pf) = std::env::var(base) {
            out.push(PathBuf::from(&pf).join("Microsoft VS Code").join("Code.exe"));
        }
    }
    for name in ["code.exe", "code.cmd"] {
        if let Some(p) = find_in_path(name) {
            out.push(p);
        }
    }
    out
}

fn idea_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    for name in ["idea64.exe", "idea.exe", "idea.cmd", "idea.bat"] {
        if let Some(p) = find_in_path(name) {
            out.push(p);
        }
    }
    if let Ok(home) = std::env::var("IDEA_HOME") {
        out.push(PathBuf::from(home).join("bin").join("idea64.exe"));
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let toolbox = PathBuf::from(&local).join("JetBrains").join("Toolbox");
        // Toolbox 生成的启动脚本
        out.push(toolbox.join("scripts").join("idea.cmd"));
        out.push(toolbox.join("scripts").join("idea.bat"));
        // Toolbox 管理的应用：apps/IDEA-*/ch-*/bin/idea64.exe
        if let Ok(apps) = std::fs::read_dir(toolbox.join("apps")) {
            for app in apps.flatten() {
                if !app.file_name().to_string_lossy().to_uppercase().starts_with("IDEA") {
                    continue;
                }
                if let Ok(chs) = std::fs::read_dir(app.path()) {
                    for ch in chs.flatten() {
                        let exe = ch.path().join("bin").join("idea64.exe");
                        if exe.is_file() {
                            out.push(exe);
                        }
                    }
                }
            }
        }
        // 官方安装器默认目录
        for product in ["IntelliJ IDEA Ultimate", "IntelliJ IDEA Community Edition"] {
            out.push(
                PathBuf::from(&local)
                    .join("Programs")
                    .join(product)
                    .join("bin")
                    .join("idea64.exe"),
            );
        }
    }
    if let Ok(pf) = std::env::var("ProgramFiles") {
        if let Ok(dirs) = std::fs::read_dir(PathBuf::from(&pf).join("JetBrains")) {
            for d in dirs.flatten() {
                out.push(d.path().join("bin").join("idea64.exe"));
            }
        }
    }
    out
}

/// 从开始菜单的 JetBrains 快捷方式解析 IDEA 可执行文件（覆盖绿色版等非标准安装）
#[cfg(windows)]
fn start_menu_idea() -> Option<PathBuf> {
    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$ws = New-Object -ComObject WScript.Shell
$dirs = @("$env:ProgramData\Microsoft\Windows\Start Menu\Programs\JetBrains", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\JetBrains")
Get-ChildItem $dirs -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
  $t = $ws.CreateShortcut($_.FullName).TargetPath
  if ($t -and (Split-Path $t -Leaf) -match '^idea(64)?\.exe$') { $t }
} | Select-Object -First 1
"#;
    let out = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if path.is_empty() {
        return None;
    }
    let pb = PathBuf::from(path);
    if pb.is_file() {
        Some(pb)
    } else {
        None
    }
}

fn find_editor(editor: &str) -> Result<PathBuf, String> {
    let candidates: Vec<PathBuf> = match editor {
        "vscode" => vscode_candidates(),
        "idea" => {
            let mut v = idea_candidates();
            #[cfg(windows)]
            if let Some(p) = start_menu_idea() {
                v.push(p);
            }
            v
        }
        other => return Err(format!("不支持的编辑器: {other}")),
    };
    candidates.into_iter().find(|p| p.is_file()).ok_or_else(|| match editor {
        "vscode" => "未找到 VS Code。请安装 VS Code 或将其 bin 目录加入 PATH。".to_string(),
        _ => "未找到 IntelliJ IDEA。请安装 IntelliJ IDEA（PATH / Toolbox / 标准安装目录 / 开始菜单快捷方式均未找到）。".to_string(),
    })
}

/// 用指定编辑器打开目录：editor = "vscode" | "idea"
#[tauri::command]
pub fn open_in_editor(editor: String, path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err(format!("目录不存在: {path}"));
    }
    let exe = find_editor(&editor)?;
    let ext = exe
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    let spawn_res = if ext == "cmd" || ext == "bat" {
        #[cfg(windows)]
        {
            let mut c = Command::new("cmd");
            c.args(["/C"]).arg(&exe).arg(&path);
            c.creation_flags(CREATE_NO_WINDOW);
            c.spawn()
        }
        #[cfg(not(windows))]
        {
            Command::new(&exe).arg(&path).spawn()
        }
    } else {
        Command::new(&exe).arg(&path).spawn()
    };
    spawn_res
        .map(|_| ())
        .map_err(|e| format!("启动 {} 失败: {e}", exe.display()))
}
