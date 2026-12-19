use serde::Serialize;
use std::env;
use std::path::PathBuf;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ShellOption {
    pub id: String,
    pub label: String,
}

pub struct ResolvedShell {
    pub exe: String,
    pub args: Vec<String>,
}

pub fn find_in_path(exe: &str) -> Option<PathBuf> {
    let paths = env::var_os("PATH")?;
    for dir in env::split_paths(&paths) {
        let candidate = dir.join(exe);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn find_pwsh() -> Option<PathBuf> {
    if let Some(p) = find_in_path("pwsh.exe") {
        return Some(p);
    }
    let known = [
        r"C:\Program Files\PowerShell\7\pwsh.exe",
        r"C:\Program Files\PowerShell\6\pwsh.exe",
    ];
    for c in known {
        let p = PathBuf::from(c);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

pub fn find_git_bash() -> Option<PathBuf> {
    for c in [
        r"C:\Program Files\Git\bin\bash.exe",
        r"C:\Program Files (x86)\Git\bin\bash.exe",
    ] {
        let p = PathBuf::from(c);
        if p.is_file() {
            return Some(p);
        }
    }
    // 从 PATH 中的 git.exe 推导: <Git>\cmd\git.exe -> <Git>\bin\bash.exe
    if let Some(git) = find_in_path("git.exe") {
        if let Some(git_root) = git.parent().and_then(|p| p.parent()) {
            let bash = git_root.join("bin").join("bash.exe");
            if bash.is_file() {
                return Some(bash);
            }
        }
    }
    if let Some(bash) = find_in_path("bash.exe") {
        if bash.to_string_lossy().to_lowercase().contains("git") {
            return Some(bash);
        }
    }
    None
}

fn resolve_powershell() -> ResolvedShell {
    let exe = find_in_path("powershell.exe")
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| "powershell.exe".to_string());
    ResolvedShell {
        exe,
        args: vec!["-NoLogo".into()],
    }
}

pub fn resolve_shell(pref: &str) -> ResolvedShell {
    let mut pref = match pref {
        "pwsh" | "powershell" | "gitbash" | "cmd" => pref,
        _ => "auto",
    };
    if pref == "auto" {
        pref = if find_pwsh().is_some() { "pwsh" } else { "powershell" };
    }
    match pref {
        "pwsh" => match find_pwsh() {
            Some(p) => ResolvedShell {
                exe: p.to_string_lossy().into_owned(),
                args: vec!["-NoLogo".into()],
            },
            None => resolve_powershell(),
        },
        "cmd" => ResolvedShell {
            exe: env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".into()),
            args: vec![],
        },
        "gitbash" => match find_git_bash() {
            Some(p) => ResolvedShell {
                exe: p.to_string_lossy().into_owned(),
                args: vec!["--login".into(), "-i".into()],
            },
            None => resolve_powershell(),
        },
        _ => resolve_powershell(),
    }
}

#[tauri::command]
pub fn detect_shells() -> Vec<ShellOption> {
    let has_pwsh = find_pwsh().is_some();
    let auto_label = if has_pwsh {
        "自动 (PowerShell 7)"
    } else {
        "自动 (Windows PowerShell)"
    };
    let mut list = vec![ShellOption {
        id: "auto".into(),
        label: auto_label.into(),
    }];
    if has_pwsh {
        list.push(ShellOption {
            id: "pwsh".into(),
            label: "PowerShell 7 (pwsh)".into(),
        });
    }
    list.push(ShellOption {
        id: "powershell".into(),
        label: "Windows PowerShell".into(),
    });
    if find_git_bash().is_some() {
        list.push(ShellOption {
            id: "gitbash".into(),
            label: "Git Bash".into(),
        });
    }
    list.push(ShellOption {
        id: "cmd".into(),
        label: "命令提示符 (cmd)".into(),
    });
    list
}
