/** 弹窗：打开已有工作空间（选择/填写已有目录 → 扫描其下 git worktree → 恢复为成员） */
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { openModal, type ModalHandle } from "../modal";
import { refreshProject, selectWorkspace } from "../ops";
import { findProject, persist, store } from "../state";
import type { ScannedWorktree, Workspace } from "../types";
import { baseName, esc, pathEq, pathKey, toast } from "../utils";
import { renderSidebar } from "../views";

const normDir = (d: string) => d.trim().replace(/[\\/]+$/, "");

const BODY_HTML = `
    <div class="form-row">
      <label for="open-dir">工作空间目录</label>
      <div class="input-row">
        <input id="open-dir" type="text" placeholder="选择或填写已有的工作空间目录，例如 D:\\workspaces\\483921" autocomplete="off" spellcheck="false" />
        <button type="button" class="btn" id="open-browse">浏览…</button>
      </div>
      <div class="hint">选择一个已在磁盘上的工作空间目录，会自动扫描目录下的 git worktree 子目录并恢复为工作空间成员</div>
    </div>
    <div class="form-row">
      <label for="open-name">工作空间名称（需求名，可中文）</label>
      <input id="open-name" type="text" placeholder="默认取目录名，可修改" autocomplete="off" spellcheck="false" />
    </div>
    <div class="form-row">
      <label>检测到的 worktree <span class="section-count" id="open-count">0</span></label>
      <div id="open-scan-result"></div>
    </div>`;

const SCAN_IDLE_HTML = `<div class="hint">填写或选择目录后自动扫描其中的 git worktree 子目录</div>`;

function scanResultHtml(items: ScannedWorktree[]): string {
  if (items.length === 0) {
    return `<div class="hint warn">未在该目录下检测到 git worktree 子目录，将作为空工作空间打开（之后可点工作空间行的 ＋ 添加 worktree）</div>`;
  }
  return `<div class="scan-list">${items
    .map(
      (d) =>
        `<div class="scan-item"><span class="scan-proj">${esc(d.projectName)}</span><span class="scan-branch" title="${esc(d.path)}">${esc(d.branch)}</span><span class="mi-path" title="${esc(d.path)}">${esc(baseName(d.path))}</span></div>`,
    )
    .join("")}</div>`;
}

/** 扫描结果面板：防抖扫描 + 并发序号保护，返回最近一次扫描结果 */
function createScanPanel(resultEl: HTMLDivElement, countEl: HTMLSpanElement, dirInput: HTMLInputElement) {
  let seq = 0;
  let timer: number | undefined;
  let last: { dir: string; items: ScannedWorktree[] } | null = null;

  const showIdle = () => {
    countEl.textContent = "0";
    resultEl.innerHTML = SCAN_IDLE_HTML;
  };

  async function scan() {
    const dir = normDir(dirInput.value);
    const mySeq = ++seq;
    if (!dir) {
      last = null;
      showIdle();
      return;
    }
    resultEl.innerHTML = `<div class="hint">扫描中…</div>`;
    try {
      const items = await api.scanWorkspaceDir(dir);
      if (mySeq !== seq) return;
      last = { dir, items };
      countEl.textContent = String(items.length);
      resultEl.innerHTML = scanResultHtml(items);
    } catch (e) {
      if (mySeq !== seq) return;
      last = null;
      countEl.textContent = "0";
      resultEl.innerHTML = `<div class="hint warn">无法扫描该目录：${esc(String(e))}</div>`;
    }
  }

  return {
    showIdle,
    scan,
    getLast: () => last,
    schedule: () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void scan(), 350);
    },
    dispose: () => window.clearTimeout(timer),
  };
}

/** 把扫描到的主仓库补进内部仓库列表，创建工作空间并打开 */
async function importWorkspace(
  h: ModalHandle,
  dir: string,
  items: ScannedWorktree[],
  rawName: string,
) {
  const name = rawName.trim() || baseName(dir) || "工作空间";
  if (store.workspaces.some((w) => w.name.toLowerCase() === name.toLowerCase())) {
    h.showError("已存在同名工作空间，请修改名称");
    return;
  }
  const newProjects = new Map<string, { path: string; name: string }>();
  for (const d of items) {
    if (!findProject(d.projectPath) && !newProjects.has(pathKey(d.projectPath))) {
      newProjects.set(pathKey(d.projectPath), { path: d.projectPath, name: d.projectName });
    }
  }
  for (const p of newProjects.values()) {
    store.projects.push({ path: p.path, name: p.name, worktrees: [], error: null, loading: false });
  }
  const ws: Workspace = {
    id: crypto.randomUUID(),
    name,
    dir,
    collapsed: false,
    worktrees: items.map((d) => ({ projectPath: d.projectPath, worktreePath: d.path })),
  };
  store.workspaces.push(ws);
  h.close();
  persist();
  const projKeys = Array.from(new Set(items.map((d) => pathKey(d.projectPath))));
  for (const key of projKeys) {
    const p = store.projects.find((x) => pathKey(x.path) === key);
    if (p) await refreshProject(p.path);
  }
  renderSidebar();
  await selectWorkspace(ws.id);
  toast(
    items.length > 0
      ? `已打开工作空间「${name}」，恢复 ${items.length} 个 worktree`
      : `已打开工作空间「${name}」`,
  );
}

export function openExistingWorkspaceModal() {
  let nameTouched = false;
  let scanPanel: ReturnType<typeof createScanPanel> | null = null;

  const handle = openModal({
    titleHtml: "打开已有工作空间",
    bodyHtml: BODY_HTML,
    submitText: "打开",
    busyText: "打开中…",
    submitId: "open-submit",
    cancelId: "open-cancel",
    errorId: "open-error",
    focusSelector: "#open-dir",
    onClose: () => scanPanel?.dispose(),
    onSubmit: async (h) => {
      const dir = normDir(dirInput.value);
      if (!dir) return h.showError("请选择或填写已有的工作空间目录");
      // 已打开过：直接选中并打开终端
      const existing = store.workspaces.find((w) => pathEq(w.dir, dir));
      if (existing) {
        h.close();
        await selectWorkspace(existing.id);
        toast("该工作空间已在列表中，已为你选中");
        return;
      }
      const cached = scanPanel?.getLast();
      const items =
        cached && pathEq(cached.dir, dir) ? cached.items : await api.scanWorkspaceDir(dir);
      await importWorkspace(h, dir, items, nameInput.value);
    },
  });

  const dirInput = handle.modal.querySelector<HTMLInputElement>("#open-dir")!;
  const browseBtn = handle.modal.querySelector<HTMLButtonElement>("#open-browse")!;
  const nameInput = handle.modal.querySelector<HTMLInputElement>("#open-name")!;
  const countEl = handle.modal.querySelector<HTMLSpanElement>("#open-count")!;
  const resultEl = handle.modal.querySelector<HTMLDivElement>("#open-scan-result")!;
  scanPanel = createScanPanel(resultEl, countEl, dirInput);
  const panel = scanPanel;

  dirInput.addEventListener("input", () => {
    if (!nameTouched) nameInput.value = baseName(normDir(dirInput.value)) || "";
    panel.schedule();
  });
  browseBtn.addEventListener("click", () => {
    void (async () => {
      // 默认定位到设置里的「工作空间上级目录」
      const picked = await open({
        directory: true,
        multiple: false,
        title: "选择已有的工作空间目录",
        defaultPath: store.workspaceRoot || undefined,
      });
      if (typeof picked === "string" && picked) {
        dirInput.value = picked;
        if (!nameTouched) nameInput.value = baseName(normDir(picked)) || "";
        void panel.scan();
      }
    })();
  });
  nameInput.addEventListener("input", () => {
    nameTouched = true;
  });

  panel.showIdle();
}
