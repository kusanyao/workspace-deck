/** 业务操作层：项目 / 工作空间 / worktree 的状态变更入口。
 *  约定：这里是对 store 做结构性修改的唯一入口，每个操作自己负责渲染与持久化。 */
import { confirm, message, open } from "@tauri-apps/plugin-dialog";
import { api } from "./api";
import { findProject, findWorkspace, persist, store } from "./state";
import { terminalManager } from "./terminal";
import type { Project, WorktreeInfo } from "./types";
import { pathEq, toast } from "./utils";
import { renderMain, renderSidebar, renderTabs } from "./views";

// ---------- 项目 ----------

const refreshSeq = new Map<string, number>();

/** 刷新某仓库的 worktree 列表（带请求序号，避免并发刷新乱序覆盖） */
export async function refreshProject(path: string) {
  const p = findProject(path);
  if (!p) return;
  const seq = (refreshSeq.get(path) ?? 0) + 1;
  refreshSeq.set(path, seq);
  p.loading = true;
  let worktrees: WorktreeInfo[];
  let error: string | null = null;
  try {
    worktrees = await api.listWorktrees(p.path);
  } catch (e) {
    error = String(e);
    worktrees = [];
  }
  if (refreshSeq.get(path) !== seq) return; // 已有更新的请求，丢弃过期结果
  p.worktrees = worktrees;
  p.error = error;
  p.loading = false;
  renderSidebar();
  if (store.selectedWorkspace) renderMain();
}

/** 弹出目录选择框选择 Git 仓库并加入内部仓库列表；返回新增（或已存在）的 Project；取消/失败返回 null */
export async function addProjectFlow(): Promise<Project | null> {
  const dir = await open({ directory: true, multiple: false, title: "选择 Git 仓库目录" });
  if (!dir || Array.isArray(dir)) return null;
  try {
    const info = await api.resolveRepo(dir);
    const existing = findProject(info.path);
    if (existing) {
      toast("该仓库已在项目列表中");
      return existing;
    }
    const p: Project = {
      path: info.path,
      name: info.name,
      worktrees: [],
      error: null,
      loading: false,
    };
    store.projects.push(p);
    persist();
    await refreshProject(p.path);
    return p;
  } catch (e) {
    await message(String(e), { title: "无法添加项目", kind: "error" });
    return null;
  }
}

// ---------- 工作空间 ----------

export function toggleWorkspace(id: string | null) {
  const ws = findWorkspace(id);
  if (!ws) return;
  ws.collapsed = !ws.collapsed;
  renderSidebar();
  persist();
}

export function ungroupWorktree(wsId: string, wtPath: string) {
  const ws = findWorkspace(wsId);
  if (!ws) return;
  ws.worktrees = ws.worktrees.filter((m) => !pathEq(m.worktreePath, wtPath));
  renderSidebar();
  renderMain();
  persist();
  toast("已移出工作空间（worktree 目录未删除）");
}

/** 选中工作空间：打开右侧终端（必要的话创建默认终端） */
export async function selectWorkspace(id: string | null) {
  const ws = findWorkspace(id);
  store.selectedWorkspace = ws ? ws.id : null;
  renderSidebar();
  renderMain();
  if (ws) {
    if (!ws.dir) {
      terminalManager.setActiveOwner(null);
      toast("该工作空间未设置目录");
    } else {
      await terminalManager.selectOwner(ws.id, ws.dir);
    }
  } else {
    terminalManager.setActiveOwner(null);
  }
  renderTabs();
  persist();
}

export async function deleteWorkspace(id: string | null) {
  const ws = findWorkspace(id);
  if (!ws) return;
  const ok = await confirm(
    `删除工作空间 “${ws.name}”？\n\n将关闭其终端会话；工作空间目录和其中的 worktree 都不会被删除。`,
    { title: "删除工作空间", kind: "warning" },
  );
  if (!ok) return;
  if (store.selectedWorkspace === ws.id) {
    store.selectedWorkspace = null;
    terminalManager.setActiveOwner(null);
  }
  await terminalManager.closeOwnerTabs(ws.id);
  store.workspaces = store.workspaces.filter((w) => w.id !== ws.id);
  renderSidebar();
  renderMain();
  renderTabs();
  persist();
  toast("已删除工作空间");
}

// ---------- worktree ----------

export async function removeWorktree(projectPath: string, wtPath: string) {
  const ok = await confirm(
    `删除 worktree？\n\n${wtPath}\n\n只删除工作目录，不会删除分支；同时会从工作空间中移除。`,
    { title: "移除 worktree", kind: "warning" },
  );
  if (!ok) return;

  const forceRemove = async (): Promise<boolean> => {
    try {
      await api.removeWorktree(projectPath, wtPath, true);
      return true;
    } catch (e) {
      await message(`移除失败：\n${String(e)}`, { title: "移除 worktree", kind: "error" });
      return false;
    }
  };

  let failure: string | null = null;
  try {
    await api.removeWorktree(projectPath, wtPath, false);
  } catch (e) {
    failure = String(e);
  }
  if (failure !== null) {
    const force = await confirm(
      `移除失败：\n${failure}\n\n可能存在未提交改动，是否强制删除该 worktree？`,
      { title: "强制移除", kind: "warning" },
    );
    if (!force) {
      await refreshProject(projectPath);
      renderMain();
      return;
    }
    if (!(await forceRemove())) {
      await refreshProject(projectPath);
      return;
    }
  }

  // 从所有工作空间中移除成员记录
  for (const ws of store.workspaces) {
    ws.worktrees = ws.worktrees.filter((m) => !pathEq(m.worktreePath, wtPath));
  }
  await refreshProject(projectPath);
  renderMain();
  renderTabs();
  persist();
  toast("已移除 worktree");
}
