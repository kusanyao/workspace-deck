import { invoke } from "@tauri-apps/api/core";
import type { RepoInfo, ScannedWorktree, ShellOption, WorktreeInfo } from "./types";

/** 后端 Tauri 命令的类型化封装 */
export const api = {
  resolveRepo: (path: string) => invoke<RepoInfo>("resolve_repo", { path }),

  listWorktrees: (repoPath: string) => invoke<WorktreeInfo[]>("list_worktrees", { repoPath }),

  createWorktreeFromRemote: (repoPath: string, branch: string, dir: string) =>
    invoke<string>("create_worktree_from_remote", { repoPath, branch, dir }),

  removeWorktree: (repoPath: string, worktreePath: string, force: boolean) =>
    invoke<void>("remove_worktree", { repoPath, worktreePath, force }),

  ensureDir: (path: string) => invoke<void>("ensure_dir", { path }),

  scanWorkspaceDir: (dir: string) => invoke<ScannedWorktree[]>("scan_workspace_dir", { dir }),

  revealInExplorer: (path: string) => invoke<void>("reveal_in_explorer", { path }),

  openInEditor: (editor: "vscode" | "idea", path: string) =>
    invoke<void>("open_in_editor", { editor, path }),

  detectShells: () => invoke<ShellOption[]>("detect_shells"),

  loadState: () => invoke<string | null>("load_state"),
  saveState: (state: string) => invoke<void>("save_state", { state }),

  ptySpawn: (p: { id: string; cwd: string; cols: number; rows: number; shell: string }) =>
    invoke<void>("pty_spawn", p),

  ptyWrite: (id: string, data: string) => invoke<void>("pty_write", { id, data }),
  ptyResize: (id: string, cols: number, rows: number) =>
    invoke<void>("pty_resize", { id, cols, rows }),
  ptyKill: (id: string) => invoke<void>("pty_kill", { id }),
};
