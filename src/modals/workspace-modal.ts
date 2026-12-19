/** 弹窗：新建工作空间（名称 + 随机/手填目录编号）/ 编辑已有工作空间（仅改名） */
import { api } from "../api";
import { openModal } from "../modal";
import { selectWorkspace } from "../ops";
import { findWorkspace, persist, store } from "../state";
import type { Workspace } from "../types";
import { esc, joinPath, pathEq } from "../utils";
import { renderMain, renderSidebar } from "../views";

/** 生成一个随机的 6 位目录编号，避免与现有工作空间目录冲突 */
function genWorkspaceCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const code = String(100000 + (buf[0] % 900000));
    if (store.workspaceRoot && store.workspaces.some((w) => pathEq(w.dir, joinPath(store.workspaceRoot, code)))) {
      continue;
    }
    return code;
  }
  return String(Date.now()).slice(-6);
}

function nameRowHtml(value = ""): string {
  return `
    <div class="form-row">
      <label for="ws-name">工作空间名称（需求名，可中文）</label>
      <input id="ws-name" type="text" placeholder="例如 登录改版" autocomplete="off" spellcheck="false" value="${esc(value)}" />
      <div class="hint">一个工作空间对应一个需求，可在其中加入多个项目的 worktree</div>
    </div>`;
}

export function openCreateWorkspaceModal() {
  const bodyHtml = `
    ${nameRowHtml()}
    <div class="form-row">
      <label for="ws-code">目录编号</label>
      <div class="input-row">
        <input id="ws-code" type="text" placeholder="随机编号，可手动修改" autocomplete="off" spellcheck="false" value="${esc(genWorkspaceCode())}" />
        <button type="button" class="btn" id="ws-code-random" title="换一个随机编号">随机</button>
      </div>
      <div class="hint" id="ws-dir-hint"></div>
    </div>`;

  const handle = openModal({
    titleHtml: "新建工作空间",
    bodyHtml,
    submitText: "创建",
    busyText: "创建中…",
    submitId: "ws-submit",
    cancelId: "ws-cancel",
    errorId: "ws-error",
    focusSelector: "#ws-name",
    onSubmit: async (h) => {
      const name = nameInput.value.trim();
      if (!name) {
        h.showError("请填写工作空间名称");
        return;
      }
      if (store.workspaces.some((w) => w.name.toLowerCase() === name.toLowerCase())) {
        h.showError("已存在同名工作空间");
        return;
      }
      if (!store.workspaceRoot) {
        h.showError("请先在右上角「⚙ 设置」中配置工作空间上级目录");
        return;
      }
      const code = codeInput.value.trim();
      if (!code) {
        h.showError("请填写目录编号");
        return;
      }
      if (/[\\/:*?"<>|]/.test(code) || code === "." || code === "..") {
        h.showError('目录编号不能包含 \\ / : * ? " < > | 等字符');
        return;
      }
      const dir = joinPath(store.workspaceRoot, code);
      if (store.workspaces.some((w) => pathEq(w.dir, dir))) {
        h.showError("该编号对应的目录已被其他工作空间使用，请换一个编号");
        return;
      }
      await api.ensureDir(dir);
      const ws: Workspace = { id: crypto.randomUUID(), name, dir, collapsed: false, worktrees: [] };
      store.workspaces.push(ws);
      h.close();
      persist();
      renderSidebar();
      await selectWorkspace(ws.id);
    },
  });

  const nameInput = handle.modal.querySelector<HTMLInputElement>("#ws-name")!;
  const codeInput = handle.modal.querySelector<HTMLInputElement>("#ws-code")!;
  const randomBtn = handle.modal.querySelector<HTMLButtonElement>("#ws-code-random")!;
  const dirHint = handle.modal.querySelector<HTMLDivElement>("#ws-dir-hint")!;

  function refreshDirHint() {
    if (!store.workspaceRoot) {
      dirHint.classList.add("warn");
      dirHint.textContent = "未设置工作空间上级目录，请先点击右上角「⚙ 设置」进行配置";
      return;
    }
    dirHint.classList.remove("warn");
    const code = codeInput.value.trim();
    dirHint.textContent = code
      ? `工作空间目录：${joinPath(store.workspaceRoot, code)}（= 上级目录 + 目录编号，编号可手动修改）`
      : "工作空间目录 = 上级目录 + 目录编号；请填写目录编号";
  }

  codeInput.addEventListener("input", refreshDirHint);
  randomBtn.addEventListener("click", () => {
    codeInput.value = genWorkspaceCode();
    refreshDirHint();
    codeInput.focus();
    codeInput.select();
  });
  refreshDirHint();
}

export function openEditWorkspaceModal(wsId: string | null) {
  const ws = findWorkspace(wsId);
  if (!ws) return;
  const bodyHtml = `
    ${nameRowHtml(ws.name)}
    <div class="form-row">
      <label>工作空间目录</label>
      <div class="fixed-field">
        <span class="mi-path" title="${esc(ws.dir)}">${esc(ws.dir || "（未设置目录）")}</span>
      </div>
      <div class="hint">编辑已有工作空间只能修改名称，目录 / 编号不可修改</div>
    </div>`;

  const handle = openModal({
    titleHtml: `编辑工作空间 <span class="muted">· ${esc(ws.name)}</span>`,
    bodyHtml,
    submitText: "保存",
    busyText: "保存中…",
    submitId: "ws-submit",
    cancelId: "ws-cancel",
    errorId: "ws-error",
    focusSelector: "#ws-name",
    onSubmit: (h) => {
      const name = nameInput.value.trim();
      if (!name) {
        h.showError("请填写工作空间名称");
        return;
      }
      if (store.workspaces.some((w) => w.id !== ws.id && w.name.toLowerCase() === name.toLowerCase())) {
        h.showError("已存在同名工作空间");
        return;
      }
      ws.name = name;
      h.close();
      renderSidebar();
      if (store.selectedWorkspace === ws.id) renderMain();
      persist();
    },
  });
  const nameInput = handle.modal.querySelector<HTMLInputElement>("#ws-name")!;
}
