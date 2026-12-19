/** 右键菜单（工作空间 / worktree）与右上角「＋ 工作空间 ▾」下拉菜单 */
import { api } from "./api";
import { openAddWorktreeModal } from "./modals/add-worktree-modal";
import { openExistingWorkspaceModal } from "./modals/open-workspace-modal";
import { openCreateWorkspaceModal, openEditWorkspaceModal } from "./modals/workspace-modal";
import { deleteWorkspace, removeWorktree, ungroupWorktree } from "./ops";
import { findWorkspace } from "./state";
import { $, toast } from "./utils";

const sidebarListEl = $<HTMLDivElement>("sidebar-list");
const contextMenuEl = $<HTMLDivElement>("context-menu");
const worktreeMenuEl = $<HTMLDivElement>("worktree-menu");
const headerMenuEl = $<HTMLDivElement>("header-menu");
const btnNewWorkspace = $<HTMLButtonElement>("btn-new-workspace");

let contextMenuWsId: string | null = null;
let wtMenuState: { wsId: string; path: string; projectPath: string | null; stale: boolean } | null =
  null;

function positionMenuAt(el: HTMLElement, x: number, y: number) {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const left = Math.max(4, Math.min(x, window.innerWidth - w - 4));
  const top = Math.max(4, Math.min(y, window.innerHeight - h - 4));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

function hideContextMenu() {
  if (contextMenuEl.classList.contains("hidden")) return;
  contextMenuEl.classList.add("hidden");
  contextMenuWsId = null;
}

function hideWorktreeMenu() {
  if (worktreeMenuEl.classList.contains("hidden")) return;
  worktreeMenuEl.classList.add("hidden");
  wtMenuState = null;
}

function hideHeaderMenu() {
  if (headerMenuEl.classList.contains("hidden")) return;
  headerMenuEl.classList.add("hidden");
}

function hideAllMenus() {
  hideContextMenu();
  hideWorktreeMenu();
  hideHeaderMenu();
}

function showWorkspaceContextMenu(wsId: string, x: number, y: number) {
  const ws = findWorkspace(wsId);
  if (!ws) return;
  hideWorktreeMenu();
  hideHeaderMenu();
  contextMenuWsId = ws.id;
  contextMenuEl.classList.remove("hidden");
  positionMenuAt(contextMenuEl, x, y);
}

function showWorktreeContextMenu(
  wsId: string,
  path: string,
  projectPath: string | null,
  stale: boolean,
  x: number,
  y: number,
) {
  hideContextMenu();
  hideHeaderMenu();
  wtMenuState = { wsId, path, projectPath, stale };
  const ungroupItem = worktreeMenuEl.querySelector<HTMLElement>(
    '[data-wt-action="ungroup-worktree"]',
  )!;
  const deleteItem = worktreeMenuEl.querySelector<HTMLElement>(
    '[data-wt-action="remove-worktree"]',
  )!;
  const editorSep = worktreeMenuEl.querySelector<HTMLElement>('[data-wt-sep="editor"]')!;
  const deleteSep = worktreeMenuEl.querySelector<HTMLElement>('[data-wt-sep="delete"]')!;
  ungroupItem.textContent = stale ? "↩ 从工作空间移除" : "↩ 移出工作空间";
  // 失效成员的目录已不存在：不提供编辑器打开与删除
  for (const sel of ['[data-wt-action="open-vscode"]', '[data-wt-action="open-idea"]']) {
    worktreeMenuEl.querySelector<HTMLElement>(sel)!.classList.toggle("hidden", stale);
  }
  editorSep.classList.toggle("hidden", stale);
  const canDelete = !stale && !!projectPath;
  deleteItem.classList.toggle("hidden", !canDelete);
  deleteSep.classList.toggle("hidden", !canDelete);
  worktreeMenuEl.classList.remove("hidden");
  positionMenuAt(worktreeMenuEl, x, y);
}

function openHeaderMenu() {
  hideContextMenu();
  hideWorktreeMenu();
  headerMenuEl.classList.remove("hidden");
  const rect = btnNewWorkspace.getBoundingClientRect();
  const w = headerMenuEl.offsetWidth;
  const left = Math.min(rect.right - w, window.innerWidth - w - 4);
  positionMenuAt(headerMenuEl, left, rect.bottom + 4);
}

export function initMenus() {
  sidebarListEl.addEventListener("contextmenu", (e) => {
    const target = e.target as HTMLElement;
    const wtRow = target.closest<HTMLElement>(".worktree-row");
    if (wtRow && wtRow.dataset.path) {
      const wsEl = wtRow.closest<HTMLElement>(".workspace");
      if (!wsEl?.dataset.workspace) return;
      e.preventDefault();
      const stale = wtRow.classList.contains("stale");
      showWorktreeContextMenu(
        wsEl.dataset.workspace,
        wtRow.dataset.path,
        stale ? null : (wtRow.dataset.project ?? null),
        stale,
        e.clientX,
        e.clientY,
      );
      return;
    }
    const wsEl = target.closest<HTMLElement>(".workspace");
    if (!wsEl?.dataset.workspace) return;
    e.preventDefault();
    showWorkspaceContextMenu(wsEl.dataset.workspace, e.clientX, e.clientY);
  });

  contextMenuEl.addEventListener("click", (e) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>("[data-menu-action]");
    if (!item) return;
    const action = item.dataset.menuAction;
    const wsId = contextMenuWsId;
    hideContextMenu();
    if (!wsId) return;
    switch (action) {
      case "open-dir": {
        const ws = findWorkspace(wsId);
        if (ws?.dir) api.revealInExplorer(ws.dir).catch((e) => toast(String(e)));
        else toast("该工作空间未设置目录");
        break;
      }
      case "add-worktree":
        void openAddWorktreeModal(wsId);
        break;
      case "edit-workspace":
        openEditWorkspaceModal(wsId);
        break;
      case "remove-workspace":
        void deleteWorkspace(wsId);
        break;
    }
  });

  worktreeMenuEl.addEventListener("click", (e) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>("[data-wt-action]");
    if (!item) return;
    const action = item.dataset.wtAction;
    const st = wtMenuState;
    hideWorktreeMenu();
    if (!st) return;
    if (action === "open-vscode") {
      api.openInEditor("vscode", st.path).catch((e) => toast(String(e)));
    } else if (action === "open-idea") {
      api.openInEditor("idea", st.path).catch((e) => toast(String(e)));
    } else if (action === "ungroup-worktree") {
      ungroupWorktree(st.wsId, st.path);
    } else if (action === "remove-worktree" && st.projectPath) {
      void removeWorktree(st.projectPath, st.path);
    }
  });

  headerMenuEl.addEventListener("click", (e) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>("[data-header-action]");
    if (!item) return;
    const action = item.dataset.headerAction;
    hideHeaderMenu();
    if (action === "new-workspace") openCreateWorkspaceModal();
    else if (action === "open-workspace") openExistingWorkspaceModal();
  });

  btnNewWorkspace.addEventListener("click", () => {
    if (headerMenuEl.classList.contains("hidden")) openHeaderMenu();
    else hideHeaderMenu();
  });

  document.addEventListener("mousedown", (e) => {
    const t = e.target as Node;
    if (!contextMenuEl.contains(t)) hideContextMenu();
    if (!worktreeMenuEl.contains(t)) hideWorktreeMenu();
    if (!headerMenuEl.contains(t) && !btnNewWorkspace.contains(t)) hideHeaderMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideAllMenus();
  });
  window.addEventListener("blur", hideAllMenus);
  window.addEventListener("resize", hideAllMenus);
  sidebarListEl.addEventListener("scroll", hideAllMenus);
}
