use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::mpsc;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

use crate::shells::resolve_shell;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
}

#[derive(Default)]
pub struct PtyState(Mutex<HashMap<String, PtySession>>);

#[tauri::command]
pub fn pty_spawn(
    app: AppHandle,
    state: State<PtyState>,
    id: String,
    cwd: String,
    cols: u16,
    rows: u16,
    shell: Option<String>,
) -> Result<(), String> {
    if state.0.lock().unwrap().contains_key(&id) {
        return Err("终端会话已存在".into());
    }
    let cwd_path = std::path::PathBuf::from(&cwd);
    if !cwd_path.is_dir() {
        return Err(format!("工作目录不存在: {cwd}"));
    }

    let sh = resolve_shell(shell.as_deref().unwrap_or("auto"));

    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: rows.max(1),
            cols: cols.max(1),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("openpty 失败: {e}"))?;

    let mut cmd = CommandBuilder::new(&sh.exe);
    cmd.args(&sh.args);
    cmd.cwd(&cwd_path);
    cmd.env("TERM", "xterm-256color");

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("启动 shell 失败 ({}): {e}", sh.exe))?;
    drop(pair.slave);

    let master = pair.master;
    let writer = master
        .take_writer()
        .map_err(|e| format!("获取 PTY 写入端失败: {e}"))?;
    let mut reader = master
        .try_clone_reader()
        .map_err(|e| format!("获取 PTY 读取端失败: {e}"))?;

    // 读取线程：读 PTY 输出并通过 channel 交给合并线程
    let (tx, rx) = mpsc::channel::<Vec<u8>>();
    thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    if tx.send(buf[..n].to_vec()).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });

    // 合并线程：把短时间内的小块输出合并后 base64 发给前端，避免事件风暴
    let app2 = app.clone();
    let id2 = id.clone();
    thread::spawn(move || {
        let mut pending: Vec<u8> = Vec::with_capacity(64 * 1024);
        let mut first = true;
        loop {
            let chunk = if first {
                first = false;
                rx.recv().map_err(|_| mpsc::RecvTimeoutError::Disconnected)
            } else {
                rx.recv_timeout(Duration::from_millis(4))
            };
            match chunk {
                Ok(data) => {
                    pending.extend_from_slice(&data);
                    while pending.len() < 64 * 1024 {
                        match rx.try_recv() {
                            Ok(more) => pending.extend_from_slice(&more),
                            Err(_) => break,
                        }
                    }
                    if !pending.is_empty() {
                        let _ = app2.emit(
                            "pty://output",
                            serde_json::json!({ "id": id2, "data": B64.encode(&pending) }),
                        );
                        pending.clear();
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
        if !pending.is_empty() {
            let _ = app2.emit(
                "pty://output",
                serde_json::json!({ "id": id2, "data": B64.encode(&pending) }),
            );
        }
        let _ = app2.emit("pty://exit", serde_json::json!({ "id": id2 }));
    });

    state.0.lock().unwrap().insert(
        id,
        PtySession {
            master,
            writer,
            child,
        },
    );
    Ok(())
}

#[tauri::command]
pub fn pty_write(state: State<PtyState>, id: String, data: String) -> Result<(), String> {
    let bytes = B64
        .decode(data.as_bytes())
        .map_err(|e| format!("解码失败: {e}"))?;
    let mut map = state.0.lock().unwrap();
    let session = map
        .get_mut(&id)
        .ok_or_else(|| "终端会话不存在".to_string())?;
    session.writer.write_all(&bytes).map_err(|e| format!("写入失败: {e}"))?;
    session.writer.flush().map_err(|e| format!("刷新失败: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn pty_resize(state: State<PtyState>, id: String, cols: u16, rows: u16) -> Result<(), String> {
    let map = state.0.lock().unwrap();
    let session = map
        .get(&id)
        .ok_or_else(|| "终端会话不存在".to_string())?;
    session
        .master
        .resize(PtySize {
            rows: rows.max(1),
            cols: cols.max(1),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("调整大小失败: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn pty_kill(state: State<PtyState>, id: String) -> Result<(), String> {
    let session = { state.0.lock().unwrap().remove(&id) };
    if let Some(s) = session {
        // Windows 上终止整个进程树（shell + claude 等子进程）
        #[cfg(windows)]
        if let Some(pid) = s.child.process_id() {
            let _ = std::process::Command::new("taskkill")
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
        let mut s = s;
        let _ = s.child.kill();
        drop(s);
    }
    Ok(())
}
