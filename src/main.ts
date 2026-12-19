/** 应用入口：绑定 DOM 事件、启动初始化。
 *  模块划分：state(状态+持久化) / views(渲染) / ops(业务操作) / modal(弹窗框架) / modals(各弹窗) / menus(右键与下拉菜单) / terminal(终端会话) */
import "./style.css";
import { api } from "./api";
import { initMenus } from "./menus";
import { openExistingWorkspaceModal } from "./modals/open-workspace-modal";
import { openSettingsPage } from "./modals/settings-page";
import { openCreateWorkspaceModal } from "./modals/workspace-modal";
import { refreshProject, selectWorkspace, toggleWorkspace } from "./ops";
import { findWorkspace, loadStateFromDisk, persist, persistNow, store } from "./state";
import { terminalManager } from "./terminal";
import { $ } from "./utils";
import { renderMain, renderSidebar, renderTabs } from "./views";

const sidebar = $<HTMLElement>("sidebar");
const sidebarListEl = $<HTMLDivElement>("sidebar-list");
const resizer = $<HTMLDivElement>("resizer");
const tabsBar = $<HTMLDivElement>("tabs-bar");
const btnSettings = $<HTMLButtonElement>("btn-settings");

terminalManager.setOnChange(() => renderTabs());

// ---------- 侧边栏点击（选择 / 折叠 / 空状态按钮） ----------

sidebarListEl.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const actionEl = target.closest<HTMLElement>("[data-action]");
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const wsId = actionEl.dataset.id ?? null;
  switch (action) {
    case "toggle-workspace":
      toggleWorkspace(wsId);
      break;
    case "select-workspace":
      void selectWorkspace(wsId);
      break;
    case "new-workspace":
      openCreateWorkspaceModal();
      break;
    case "open-workspace":
      openExistingWorkspaceModal();
      break;
  }
});

// ---------- 终端标签栏 ----------

tabsBar.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const btn = target.closest<HTMLElement>("[data-tab-action]");
  const tabEl = target.closest<HTMLElement>(".tab");
  if (btn && tabEl?.dataset.tab) {
    const id = tabEl.dataset.tab;
    if (btn.dataset.tabAction === "close") void terminalManager.closeTab(id);
    else if (btn.dataset.tabAction === "restart") void terminalManager.restartTab(id);
    return;
  }
  if (tabEl?.dataset.tab) {
    terminalManager.activateTab(tabEl.dataset.tab);
    return;
  }
  if (target.closest("#tab-add")) {
    const ws = findWorkspace(store.selectedWorkspace);
    if (ws && ws.dir) void terminalManager.createTab(ws.id, ws.dir);
  }
});

tabsBar.addEventListener("mousedown", (e) => {
  if (e.button !== 1) return;
  const tabEl = (e.target as HTMLElement).closest<HTMLElement>(".tab");
  if (tabEl?.dataset.tab) {
    e.preventDefault();
    void terminalManager.closeTab(tabEl.dataset.tab);
  }
});

btnSettings.addEventListener("click", openSettingsPage);

// ---------- 侧边栏宽度拖拽 ----------

let resizing = false;
let rafId = 0;
resizer.addEventListener("mousedown", (e) => {
  e.preventDefault();
  resizing = true;
  document.body.classList.add("resizing");
});
window.addEventListener("mousemove", (e) => {
  if (!resizing) return;
  store.sidebarWidth = Math.min(560, Math.max(220, e.clientX));
  sidebar.style.width = `${store.sidebarWidth}px`;
  if (rafId === 0) {
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      terminalManager.resizeActive();
    });
  }
});
window.addEventListener("mouseup", () => {
  if (!resizing) return;
  resizing = false;
  document.body.classList.remove("resizing");
  persist();
});
window.addEventListener("resize", () => terminalManager.resizeActive());

// ---------- 窗口聚焦刷新 / 离开前落盘 ----------

let focusTimer: number | undefined;
window.addEventListener("focus", () => {
  window.clearTimeout(focusTimer);
  focusTimer = window.setTimeout(() => {
    if (document.hidden) return;
    for (const p of store.projects) void refreshProject(p.path);
  }, 400);
});
window.addEventListener("beforeunload", () => {
  void persistNow();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) void persistNow();
});

// ---------- 启动 ----------

async function init() {
  store.shellOptions = await api.detectShells().catch(() => [{ id: "auto", label: "自动" }]);
  const raw = await api.loadState().catch(() => null);
  loadStateFromDisk(raw);
  if (!store.shellOptions.some((o) => o.id === store.shellPref)) store.shellPref = "auto";
  terminalManager.setShell(store.shellPref);
  sidebar.style.width = `${store.sidebarWidth}px`;
  renderSidebar();

  await Promise.all(store.projects.map((p) => refreshProject(p.path)));

  renderMain();
  if (store.selectedWorkspace) {
    const ws = findWorkspace(store.selectedWorkspace);
    if (ws && ws.dir) {
      await terminalManager.selectOwner(ws.id, ws.dir);
    } else if (!ws) {
      store.selectedWorkspace = null;
    }
  }
  renderSidebar();
  renderMain();
  renderTabs();
}

initMenus();
void init();
