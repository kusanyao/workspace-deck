/** 视图渲染：侧边栏（工作空间列表）与主区域（标题栏 / 标签栏）。只读 store，不发命令、不改状态。 */
import { findWorkspace, resolveMembership, store } from "./state";
import { terminalManager } from "./terminal";
import type { Membership, Workspace } from "./types";
import { $, baseName, esc } from "./utils";

const sidebarListEl = $<HTMLDivElement>("sidebar-list");
const mainHeader = $<HTMLElement>("main-header");
const wtNameEl = $<HTMLSpanElement>("wt-name");
const wtBranchEl = $<HTMLSpanElement>("wt-branch");
const wtPathEl = $<HTMLSpanElement>("wt-path");
const tabsBar = $<HTMLDivElement>("tabs-bar");
const emptyState = $<HTMLDivElement>("empty-state");

// ---------- 侧边栏 ----------

function memberRowHtml(m: Membership): string {
  const { wt, project } = resolveMembership(m);
  if (!wt) {
    // 成员对应的 worktree 已不存在（外部删除或项目被移除）
    const pname = project?.name ?? baseName(m.projectPath);
    return `
      <div class="worktree-row stale" data-path="${esc(m.worktreePath)}" title="${esc(m.worktreePath)}（右键：从工作空间移除）">
        <span class="wt-dot"></span>
        <div class="wt-text">
          <span class="wt-name">${esc(pname)}</span>
          <span class="wt-branch">worktree 已不存在</span>
        </div>
        <span class="badge warn">失效</span>
      </div>`;
  }
  const branch = wt.branch ?? (wt.detached ? "detached HEAD" : wt.bare ? "bare" : "");
  const badges: string[] = [];
  if (wt.isMain) badges.push('<span class="badge">主</span>');
  if (wt.prunable) badges.push('<span class="badge warn">目录缺失</span>');
  const tip = `${wt.path}（右键：${wt.isMain ? "移出工作空间" : "移出工作空间 / 删除 worktree"}）`;
  return `
    <div class="worktree-row" data-path="${esc(wt.path)}" data-project="${esc(project!.path)}" title="${esc(tip)}">
      <span class="wt-dot"></span>
      <div class="wt-text">
        <span class="wt-name">${esc(project!.name)}</span>
        <span class="wt-branch">${esc(branch || baseName(wt.path))}</span>
      </div>
      ${badges.join("")}
    </div>`;
}

function workspaceHtml(ws: Workspace): string {
  const count = ws.worktrees.length;
  const isSelected = store.selectedWorkspace === ws.id;
  let rows = "";
  if (!ws.collapsed) {
    if (count === 0) {
      rows = `<div class="ws-empty">还没有 worktree，右键点击工作空间行 → 添加 worktree…</div>`;
    } else {
      rows = ws.worktrees.map((m) => memberRowHtml(m)).join("");
    }
  }
  const dirTip = ws.dir
    ? `点击打开终端：${ws.dir}（右键：添加 worktree / 重命名 / 删除）`
    : "点击打开终端（未设置目录）（右键：添加 worktree / 重命名 / 删除）";
  return `
    <div class="workspace ${isSelected ? "selected" : ""}" data-workspace="${ws.id}">
      <div class="workspace-row" data-action="select-workspace" data-id="${ws.id}" title="${esc(dirTip)}">
        <button class="caret" data-action="toggle-workspace" data-id="${ws.id}" title="展开 / 折叠">${ws.collapsed ? "▸" : "▾"}</button>
        <span class="ws-name">${esc(ws.name)}</span>
        <span class="ws-count" title="worktree 数量">${count}</span>
      </div>
      ${ws.collapsed ? "" : `<div class="worktree-list">${rows}</div>`}
    </div>`;
}

export function renderSidebar() {
  if (store.workspaces.length === 0) {
    sidebarListEl.innerHTML = `
      <div class="empty-side">
        <div>还没有工作空间</div>
        <div class="empty-side-sub">工作空间按需求创建，一个需求可包含多个项目的 worktree</div>
        <div class="empty-actions">
          <button class="btn primary" data-action="new-workspace">＋ 新建工作空间</button>
          <button class="btn" data-action="open-workspace">打开已有工作空间…</button>
        </div>
      </div>`;
    return;
  }

  let html = `<div class="section-label">工作空间<span class="section-count">${store.workspaces.length}</span></div>`;
  for (const ws of store.workspaces) html += workspaceHtml(ws);
  sidebarListEl.innerHTML = html;
}

// ---------- 主区域 ----------

export function renderMain() {
  const ws = findWorkspace(store.selectedWorkspace);
  const hasDir = !!ws && !!ws.dir;
  mainHeader.classList.toggle("hidden", !ws);
  tabsBar.classList.toggle("hidden", !hasDir);
  emptyState.classList.toggle("hidden", hasDir);
  if (ws) {
    wtNameEl.textContent = ws.name;
    wtBranchEl.textContent = `${ws.worktrees.length} 个 worktree`;
    wtBranchEl.classList.remove("hidden");
    wtPathEl.textContent = ws.dir || "未设置工作空间目录";
  }
}

export function renderTabs() {
  const selected = store.selectedWorkspace;
  if (!selected) {
    tabsBar.innerHTML = "";
    return;
  }
  const tabs = terminalManager.tabsFor(selected);
  const activeId = terminalManager.activeTabId(selected);
  tabsBar.innerHTML =
    tabs
      .map(
        (t) => `
      <div class="tab ${t.id === activeId ? "active" : ""} ${t.exited ? "exited" : ""}" data-tab="${t.id}" title="点击切换，中键关闭">
        <span class="tab-dot"></span>
        <span class="tab-title">${esc(t.title)}</span>
        ${t.exited ? `<button class="tab-btn" data-tab-action="restart" title="重新启动">↻</button>` : ""}
        <button class="tab-btn" data-tab-action="close" title="关闭终端">✕</button>
      </div>`,
      )
      .join("") + `<button class="tab-add" id="tab-add" title="新建终端">＋</button>`;
}

/** 渲染全部区域（修改 store 后的统一刷新入口） */
export function renderAll() {
  renderSidebar();
  renderMain();
  renderTabs();
}
