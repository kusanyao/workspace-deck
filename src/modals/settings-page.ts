/** 设置页面：工作空间上级目录 + 终端 Shell */
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { persist, store } from "../state";
import { terminalManager } from "../terminal";
import { $, esc, toast } from "../utils";

function settingsPageHtml(): string {
  return `
    <div class="settings-page">
      <div class="settings-panel" role="dialog" aria-modal="true">
        <header class="settings-header">
          <span class="settings-title">设置</span>
          <button type="button" class="btn" id="set-close">关闭</button>
        </header>
        <div class="settings-body">
          <div class="settings-group">
            <div class="settings-group-title">工作空间</div>
            <div class="form-row">
              <label for="set-ws-root">工作空间上级目录</label>
              <div class="input-row">
                <input id="set-ws-root" type="text" placeholder="例如 D:\\workspaces" autocomplete="off" spellcheck="false" value="${esc(store.workspaceRoot)}" />
                <button type="button" class="btn" id="set-browse">浏览…</button>
              </div>
              <div class="hint">新建工作空间时，默认在该目录下新建以随机编号命名的子目录（例如 D:\\workspaces\\483921），编号可在新建/编辑工作空间时手动修改；工作空间目录即它的终端工作目录，往其中添加 worktree 时默认建在工作空间目录下的「项目名」子目录中。</div>
            </div>
            <div class="form-row">
              <label for="set-branch-rule">分支名规则</label>
              <input id="set-branch-rule" type="text" placeholder="例如 feature-{code}" autocomplete="off" spellcheck="false" value="${esc(store.branchRule)}" />
              <div class="hint">新增 worktree 时用它生成默认分支名（可在弹窗中手动修改）。占位符：<span class="mono">{code}</span> = 工作空间目录编号，<span class="mono">{repo}</span> = 仓库名，<span class="mono">{name}</span> = 工作空间名称；支持用 <span class="mono">/</span> 分层（如 feature/{code}）。留空则不自动生成，每次手动填写。</div>
            </div>
          </div>
          <div class="settings-group">
            <div class="settings-group-title">终端</div>
            <div class="form-row">
              <label for="set-shell">终端 Shell</label>
              <select id="set-shell">
                ${store.shellOptions.map((o) => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join("")}
              </select>
              <div class="hint">新建终端使用的 Shell（修改后对之后新建的终端生效，已打开的终端不受影响）。</div>
            </div>
          </div>
        </div>
        <footer class="settings-footer">
          <span class="hint error" id="set-error"></span>
          <button type="button" class="btn primary" id="set-save">保存</button>
        </footer>
      </div>
    </div>`;
}

export function openSettingsPage() {
  const modalRoot = $<HTMLDivElement>("modal-root");
  modalRoot.innerHTML = settingsPageHtml();

  const page = modalRoot.querySelector<HTMLDivElement>(".settings-page")!;
  const input = modalRoot.querySelector<HTMLInputElement>("#set-ws-root")!;
  const ruleInput = modalRoot.querySelector<HTMLInputElement>("#set-branch-rule")!;
  const shellSel = modalRoot.querySelector<HTMLSelectElement>("#set-shell")!;
  const browseBtn = modalRoot.querySelector<HTMLButtonElement>("#set-browse")!;
  const errorEl = modalRoot.querySelector<HTMLSpanElement>("#set-error")!;
  const saveBtn = modalRoot.querySelector<HTMLButtonElement>("#set-save")!;
  const closeBtn = modalRoot.querySelector<HTMLButtonElement>("#set-close")!;
  shellSel.value = store.shellPref;
  let busy = false;

  function close() {
    document.removeEventListener("keydown", onKey);
    modalRoot.innerHTML = "";
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  }
  async function save() {
    if (busy) return;
    busy = true;
    saveBtn.disabled = true;
    errorEl.textContent = "";
    try {
      const val = input.value.trim();
      if (val) await api.ensureDir(val);
      store.workspaceRoot = val;
      store.branchRule = ruleInput.value.trim();
      const newShell = shellSel.value;
      if (store.shellOptions.some((o) => o.id === newShell)) {
        store.shellPref = newShell;
        terminalManager.setShell(newShell);
      }
      persist();
      close();
      toast("设置已保存");
    } catch (e) {
      errorEl.textContent = String(e);
    } finally {
      busy = false;
      saveBtn.disabled = false;
    }
  }

  browseBtn.addEventListener("click", () => {
    void (async () => {
      const dir = await open({ directory: true, multiple: false, title: "选择工作空间上级目录" });
      if (typeof dir === "string" && dir) input.value = dir;
    })();
  });
  saveBtn.addEventListener("click", () => void save());
  closeBtn.addEventListener("click", close);
  page.addEventListener("mousedown", (e) => {
    if (e.target === page) close();
  });
  document.addEventListener("keydown", onKey);
  input.focus();
  input.select();
}
