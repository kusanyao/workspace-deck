use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 统一路径分隔符为 Windows 反斜杠并去掉末尾分隔符
pub fn normalize_path(p: &str) -> String {
    #[cfg(windows)]
    {
        let mut s = p.trim().replace('/', "\\");
        while s.len() > 3 && s.ends_with('\\') {
            s.pop();
        }
        s
    }
    #[cfg(not(windows))]
    {
        let mut s = p.trim().to_string();
        while s.len() > 1 && s.ends_with('/') {
            s.pop();
        }
        s
    }
}

fn run_git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.args(args).current_dir(dir);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().map_err(|e| format!("无法执行 git: {e}"))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let msg = if !stderr.is_empty() {
            stderr
        } else if !stdout.is_empty() {
            stdout
        } else {
            format!("git 退出码 {:?}", out.status.code())
        };
        return Err(msg);
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    pub path: String,
    pub name: String,
}

/// 校验目录是 git 仓库（或其子目录），返回仓库根目录
#[tauri::command]
pub fn resolve_repo(path: String) -> Result<RepoInfo, String> {
    let dir = PathBuf::from(normalize_path(&path));
    if !dir.is_dir() {
        return Err(format!("目录不存在: {path}"));
    }
    let top = run_git(&dir, &["rev-parse", "--show-toplevel"])
        .map_err(|_| format!("不是 Git 仓库目录: {path}"))?;
    let top = normalize_path(top.trim());
    let name = Path::new(&top)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&top)
        .to_string();
    Ok(RepoInfo { path: top, name })
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeInfo {
    pub path: String,
    pub head: String,
    pub branch: Option<String>,
    pub is_main: bool,
    pub bare: bool,
    pub detached: bool,
    pub locked: bool,
    pub prunable: bool,
}

fn parse_worktrees(out: &str) -> Vec<WorktreeInfo> {
    let mut list: Vec<WorktreeInfo> = Vec::new();
    let mut cur: Option<WorktreeInfo> = None;
    for raw in out.lines() {
        let line = raw.trim_end_matches('\r');
        if line.is_empty() {
            if let Some(w) = cur.take() {
                list.push(w);
            }
            continue;
        }
        let (key, value) = match line.split_once(' ') {
            Some((k, v)) => (k, v),
            None => (line, ""),
        };
        match key {
            "worktree" => {
                if let Some(w) = cur.take() {
                    list.push(w);
                }
                let is_main = list.is_empty();
                cur = Some(WorktreeInfo {
                    path: normalize_path(value),
                    head: String::new(),
                    branch: None,
                    is_main,
                    bare: false,
                    detached: false,
                    locked: false,
                    prunable: false,
                });
            }
            "HEAD" => {
                if let Some(w) = cur.as_mut() {
                    w.head = value.to_string();
                }
            }
            "branch" => {
                if let Some(w) = cur.as_mut() {
                    w.branch = Some(
                        value
                            .strip_prefix("refs/heads/")
                            .unwrap_or(value)
                            .to_string(),
                    );
                }
            }
            "bare" => {
                if let Some(w) = cur.as_mut() {
                    w.bare = true;
                }
            }
            "detached" => {
                if let Some(w) = cur.as_mut() {
                    w.detached = true;
                }
            }
            "locked" => {
                if let Some(w) = cur.as_mut() {
                    w.locked = true;
                }
            }
            "prunable" => {
                if let Some(w) = cur.as_mut() {
                    w.prunable = true;
                }
            }
            _ => {}
        }
    }
    if let Some(w) = cur.take() {
        list.push(w);
    }
    list
}

#[tauri::command]
pub fn list_worktrees(repo_path: String) -> Result<Vec<WorktreeInfo>, String> {
    let dir = PathBuf::from(&repo_path);
    if !dir.is_dir() {
        return Err(format!("项目目录不存在: {repo_path}"));
    }
    let out = run_git(&dir, &["worktree", "list", "--porcelain"])?;
    Ok(parse_worktrees(&out))
}

/// Windows 上目录被进程 cwd 占用时无法重命名，借此探测占用是否已释放
#[cfg(windows)]
fn wait_dir_unlocked(dir: &Path, timeout_ms: u64) -> bool {
    let parent = match dir.parent() {
        Some(p) => p,
        None => return true,
    };
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let probe = parent.join(format!(".wt-deck-probe-{}-{}", std::process::id(), nonce));
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(timeout_ms);
    loop {
        if !dir.exists() {
            return true;
        }
        if std::fs::rename(dir, &probe).is_ok() {
            let _ = std::fs::rename(&probe, dir);
            return true;
        }
        if std::time::Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

#[cfg(not(windows))]
fn wait_dir_unlocked(_dir: &Path, _timeout_ms: u64) -> bool {
    true
}

/// 从远程主分支创建 worktree：先 `git fetch origin` 拉取最新，再基于 origin/main（或 origin/master、
/// origin/HEAD）新建分支并在目标目录创建 worktree。返回实际使用的远程主分支引用（如 "origin/main"）。
#[tauri::command]
pub fn create_worktree_from_remote(
    repo_path: String,
    branch: String,
    dir: String,
) -> Result<String, String> {
    let repo = Path::new(&repo_path);
    if !repo.is_dir() {
        return Err(format!("仓库目录不存在: {repo_path}"));
    }
    let branch = branch.trim().to_string();
    if branch.is_empty() {
        return Err("分支名不能为空".into());
    }
    let dir = normalize_path(&dir);
    if dir.is_empty() {
        return Err("worktree 目录不能为空".into());
    }
    let target = Path::new(&dir);
    if target.exists() {
        let mut entries =
            std::fs::read_dir(target).map_err(|e| format!("无法读取目标目录: {e}"))?;
        if entries.next().is_some() {
            return Err(format!("目标目录已存在且非空:\n{dir}"));
        }
    }
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("无法创建父目录: {e}"))?;
    }

    // 1. 拉取远程最新
    run_git(repo, &["fetch", "--prune", "origin"])
        .map_err(|e| format!("拉取远程仓库失败（git fetch origin）：\n{e}"))?;

    // 2. 定位远程主分支：优先远程 HEAD 指向的默认分支（origin/master、origin/main、origin/develop 等），
    //    再回退 origin/main → origin/master → 本地缓存的 origin/HEAD
    let mut remote_ref: Option<String> = None;
    if let Ok(out) = run_git(repo, &["ls-remote", "--symref", "origin", "HEAD"]) {
        // 输出形如：ref: refs/heads/main\tHEAD
        for line in out.lines() {
            if let Some(rest) = line.strip_prefix("ref: refs/heads/") {
                if let Some(name) = rest.split_whitespace().next() {
                    let candidate = format!("origin/{name}");
                    let full = format!("refs/remotes/{candidate}");
                    if run_git(repo, &["rev-parse", "--verify", "--quiet", &full]).is_ok() {
                        remote_ref = Some(candidate);
                    }
                }
                break;
            }
        }
    }
    if remote_ref.is_none() {
        for candidate in ["origin/main", "origin/master"] {
            let full = format!("refs/remotes/{candidate}");
            if run_git(repo, &["rev-parse", "--verify", "--quiet", &full]).is_ok() {
                remote_ref = Some(candidate.to_string());
                break;
            }
        }
    }
    if remote_ref.is_none() {
        if let Ok(head) = run_git(repo, &["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]) {
            let h = head.trim().to_string();
            if !h.is_empty() {
                remote_ref = Some(h);
            }
        }
    }
    let remote_ref = remote_ref.ok_or_else(|| {
        "未找到远程主分支（origin 的默认分支 / origin/main / origin/master 均不存在）。\n请确认仓库已配置名为 origin 的远程，且已成功 fetch。"
            .to_string()
    })?;

    // 3. 基于远程主分支新建分支并创建 worktree；--no-track 不让新分支的上游指向基准远程分支
    run_git(repo, &["worktree", "add", "--no-track", "-b", &branch, &dir, &remote_ref])?;
    Ok(remote_ref)
}

#[tauri::command]
pub fn remove_worktree(repo_path: String, worktree_path: String, force: bool) -> Result<(), String> {
    let repo = Path::new(&repo_path);
    let target = Path::new(&worktree_path);
    // worktree 目录已不存在（例如被手动删除）：直接清理失效登记
    if !target.exists() {
        run_git(repo, &["worktree", "prune"])?;
        return Ok(());
    }
    // 若目录仍被进程占用（如刚关闭的终端），最多等 2.5 秒让句柄释放
    wait_dir_unlocked(target, 2500);
    let mut args: Vec<&str> = vec!["worktree", "remove"];
    if force {
        args.push("--force");
    }
    args.push(&worktree_path);
    if let Err(err) = run_git(repo, &args) {
        if !force {
            return Err(err);
        }
        // 强制模式下，若之前的失败已经把登记删掉、只剩残留目录，兜底直接清理目录
        let still_listed = run_git(repo, &["worktree", "list", "--porcelain"])
            .map(|out| {
                let flat = out.replace('/', "\\").to_lowercase();
                flat.contains(&worktree_path.replace('/', "\\").to_lowercase())
            })
            .unwrap_or(true);
        if still_listed {
            return Err(err);
        }
        if target.exists() {
            wait_dir_unlocked(target, 2000);
            std::fs::remove_dir_all(target).map_err(|e| format!("删除残留目录失败: {e}"))?;
        }
    }
    // 若 worktree 位于约定的 <仓库名>.worktrees 容器目录下且容器已空，顺手删掉空容器
    if let Some(parent) = target.parent() {
        let is_container = parent
            .file_name()
            .map(|n| n.to_string_lossy().ends_with(".worktrees"))
            .unwrap_or(false);
        if is_container {
            let _ = std::fs::remove_dir(parent); // 非空会失败，忽略
        }
    }
    Ok(())
}

fn path_eq_str(a: &str, b: &str) -> bool {
    let norm = |s: &str| {
        s.replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    };
    norm(a) == norm(b)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScannedWorktree {
    pub path: String,
    pub project_path: String,
    pub project_name: String,
    pub branch: String,
}

/// 扫描一个已存在的工作空间目录：识别其下各子目录中的 git worktree，
/// 返回 worktree 路径、所属主仓库路径/名称与分支，用于「打开已有工作空间」。
#[tauri::command]
pub fn scan_workspace_dir(dir: String) -> Result<Vec<ScannedWorktree>, String> {
    let root = PathBuf::from(normalize_path(&dir));
    if !root.is_dir() {
        return Err(format!("目录不存在: {dir}"));
    }
    let entries = std::fs::read_dir(&root).map_err(|e| format!("无法读取目录: {e}"))?;
    let mut children: Vec<PathBuf> = entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    children.sort();
    let mut out: Vec<ScannedWorktree> = Vec::new();
    for child in children {
        let child_norm = normalize_path(&child.to_string_lossy());
        // 必须是某个 git 仓库/worktree 的根目录（toplevel == 该子目录本身）
        let top = match run_git(&child, &["rev-parse", "--show-toplevel"]) {
            Ok(s) => normalize_path(s.trim()),
            Err(_) => continue,
        };
        if !path_eq_str(&top, &child_norm) {
            continue;
        }
        let list = match run_git(&child, &["worktree", "list", "--porcelain"]) {
            Ok(s) => s,
            Err(_) => continue,
        };
        let wts = parse_worktrees(&list);
        let main = match wts.first() {
            Some(m) => m,
            None => continue,
        };
        let branch = wts
            .iter()
            .find(|w| path_eq_str(&w.path, &child_norm))
            .and_then(|w| w.branch.clone())
            .filter(|b| !b.is_empty())
            .unwrap_or_else(|| "detached HEAD".to_string());
        let project_path = normalize_path(&main.path);
        let project_name = Path::new(&project_path)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("repo")
            .to_string();
        out.push(ScannedWorktree {
            path: child_norm,
            project_path,
            project_name,
            branch,
        });
    }
    Ok(out)
}

/// 创建工作空间目录（含父级）；校验为绝对路径
#[tauri::command]
pub fn ensure_dir(path: String) -> Result<(), String> {
    let p = normalize_path(&path);
    if p.is_empty() {
        return Err("目录不能为空".into());
    }
    let pb = PathBuf::from(&p);
    if !pb.is_absolute() {
        return Err(format!("请填写绝对路径: {p}"));
    }
    std::fs::create_dir_all(&pb).map_err(|e| format!("无法创建目录 {p}: {e}"))
}

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("无法打开资源管理器: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("仅支持 Windows".into())
    }
}
