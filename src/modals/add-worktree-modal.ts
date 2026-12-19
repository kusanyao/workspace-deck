/** 弹窗：为工作空间添加 worktree（选择 Git 仓库 → fetch 后基于远程主分支新建分支并创建 worktree） */
import { api } from "../api";
import { openModal } from "../modal";
import { addProjectFlow, refreshProject, selectWorkspace } from "../ops";
import { findProject, findWorkspace, persist, store } from "../state";
import type { Project, Workspace } from "../types";
import { baseName, esc, joinPath, pathEq, safeName, toast } from "../utils";

function repoOptionsHtml(): string {
  if (store.projects.length === 0) {
    return `<option value="">（还没有仓库，请点击「浏览…」选择 Git 仓库目录）</option>`;
  }
  return store.projects
    .map((p) => `<option value="${esc(p.path)}">${esc(p.name)} — ${esc(p.path)}</option>`)
    .join("");
}

/** 清理为合法 git 分支名（保留 / 分层，去掉 git 不允许的字符与首尾符号） */
function sanitizeBranchName(raw: string): string {
  return raw
    .trim()
    .replace(/[\\\s~^:?*\[@{]+/g, "-")
    .split("/")
    .map((seg) => seg.replace(/^\.+|\.+$/g, "").replace(/-{2,}/g, "-"))
    .filter(Boolean)
    .join("/")
    .replace(/^[-./]+|[-./]+$/g, "");
}

/** 按设置中的「分支名规则」生成默认分支名（{code}=工作空间目录编号，{repo}=仓库名，{name}=工作空间名称） */
function defaultBranchName(ws: Workspace, repo: Project | null): string {
  const rule = store.branchRule.trim();
  if (!rule) return "";
  const raw = rule
    .replace(/\{code\}/g, baseName(ws.dir))
    .replace(/\{repo\}/g, repo?.name ?? "")
    .replace(/\{name\}/g, ws.name);
  return sanitizeBranchName(raw);
}

function bodyHtml(initialBranch: string): string {
  const branchHint = store.branchRule.trim()
    ? `默认按设置中的分支名规则生成：${esc(store.branchRule)}（可手动修改）`
    : "未设置分支名规则，请手动填写；可在「设置」中配置（如 feature-{code}）";
  return `
    <div class="form-row">
      <label for="wt-repo">Git 仓库目录</label>
      <div class="input-row">
        <select id="wt-repo">${repoOptionsHtml()}</select>
        <button type="button" class="btn" id="wt-repo-browse" title="选择其他 Git 仓库目录">浏览…</button>
      </div>
      <div class="hint">将先执行 <span class="mono">git fetch origin</span> 拉取最新，再基于远程主分支（origin/main 或 origin/master）新建分支并创建 worktree</div>
    </div>
    <div class="form-row">
      <label for="wt-branch-name">新分支名</label>
      <input id="wt-branch-name" type="text" placeholder="例如 feat/login-page" autocomplete="off" spellcheck="false" value="${esc(initialBranch)}" />
      <div class="hint">${branchHint}</div>
    </div>
    <div class="form-row">
      <label for="wt-dir">worktree 目录</label>
      <input id="wt-dir" type="text" placeholder="默认放在工作空间目录下的项目子目录，可手动修改" autocomplete="off" spellcheck="false" />
      <div class="hint" id="wt-dir-hint"></div>
    </div>`;
}

/** 默认目录：<工作空间目录>\<仓库名>；同一工作空间已占用该目录时追加分支名后缀 */
function computeDefaultDir(ws: Workspace, repo: Project | null, branch: string): string {
  if (!repo) return "";
  const base = joinPath(ws.dir, repo.name);
  const used = ws.worktrees.some((m) => pathEq(m.worktreePath, base));
  if (!used) return base;
  return `${base}-${safeName(branch) || "wt"}`;
}

export function openAddWorktreeModal(workspaceId: string) {
  const foundWs = findWorkspace(workspaceId);
  if (!foundWs) return;
  const ws: Workspace = foundWs;
  if (!ws.dir) {
    toast("该工作空间未设置目录，无法添加 worktree");
    return;
  }

  const initialRepo = store.projects[0] ?? null;
  const handle = openModal({
    titleHtml: `添加 worktree <span class="muted">· ${esc(ws.name)}</span>`,
    bodyHtml: bodyHtml(defaultBranchName(ws, initialRepo)),
    submitText: "拉取并创建 worktree",
    busyText: "拉取中…",
    submitId: "wt-create",
    cancelId: "wt-cancel",
    errorId: "wt-error",
    focusSelector: "#wt-branch-name",
    onSubmit: async (h) => {
      const repo = currentRepo();
      if (!repo) return h.showError("请选择 Git 仓库目录");
      const branch = branchInput.value.trim();
      if (!branch) return h.showError("请填写新分支名");
      const dir = dirInput.value.trim();
      if (!dir) return h.showError("请填写 worktree 目录");
      const baseRef = await api.createWorktreeFromRemote(repo.path, branch, dir);
      ws.worktrees.push({ projectPath: repo.path, worktreePath: dir });
      h.close();
      await refreshProject(repo.path);
      persist();
      await selectWorkspace(ws.id);
      toast(`已加入工作空间「${ws.name}」：${branch}（基于 ${baseRef}）`);
    },
  });

  const repoSelect = handle.modal.querySelector<HTMLSelectElement>("#wt-repo")!;
  const repoBrowseBtn = handle.modal.querySelector<HTMLButtonElement>("#wt-repo-browse")!;
  const branchInput = handle.modal.querySelector<HTMLInputElement>("#wt-branch-name")!;
  const dirInput = handle.modal.querySelector<HTMLInputElement>("#wt-dir")!;
  const dirHint = handle.modal.querySelector<HTMLDivElement>("#wt-dir-hint")!;

  let dirTouched = false;
  let branchTouched = false;
  const currentRepo = (): Project | null => findProject(repoSelect.value || null);

  function syncDirHint() {
    const repo = currentRepo();
    dirHint.classList.toggle("warn", !repo);
    dirHint.textContent = repo
      ? `默认放在工作空间目录下：${joinPath(ws.dir, repo.name)}`
      : "请先选择 Git 仓库目录";
  }

  function syncDir() {
    if (dirTouched) return;
    dirInput.value = computeDefaultDir(ws, currentRepo(), branchInput.value);
  }

  function onRepoChanged() {
    dirTouched = false;
    handle.clearError();
    // 分支名未被手动改过时，按分支名规则重新生成（{repo} 等占位符跟仓库变化）
    if (!branchTouched) {
      branchInput.value = defaultBranchName(ws, currentRepo());
      if (branchInput.value) {
        branchInput.focus();
        branchInput.select();
      }
    }
    syncDirHint();
    syncDir();
  }

  repoSelect.addEventListener("change", onRepoChanged);
  repoBrowseBtn.addEventListener("click", () => {
    void (async () => {
      const prev = repoSelect.value;
      const p = await addProjectFlow();
      if (handle.isClosed()) return;
      if (!p) {
        repoSelect.value = prev;
        return;
      }
      repoSelect.innerHTML = repoOptionsHtml();
      repoSelect.value = p.path;
      onRepoChanged();
    })();
  });
  branchInput.addEventListener("input", () => {
    branchTouched = true;
    syncDir();
  });
  dirInput.addEventListener("input", () => {
    dirTouched = true;
  });
  dirInput.addEventListener("blur", () => {
    if (!dirInput.value.trim()) {
      dirTouched = false;
      syncDir();
    }
  });

  syncDirHint();
  syncDir();
}
