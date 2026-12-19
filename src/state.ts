import { api } from "./api";
import type {
  Membership,
  PersistedState,
  Project,
  ShellOption,
  WorktreeInfo,
  Workspace,
} from "./types";
import { baseName, pathEq } from "./utils";

export const STATE_VERSION = 2;
export const DEFAULT_BRANCH_RULE = "feature-{code}";

/** 应用全局状态（唯一可变数据源；修改后由 ops/调用方负责渲染与持久化） */
export const store = {
  projects: [] as Project[],
  workspaces: [] as Workspace[],
  /** 设置里的「工作空间上级目录」 */
  workspaceRoot: "",
  /** 设置里的「分支名规则」（新增 worktree 时用它生成默认分支名；空 = 不自动生成） */
  branchRule: DEFAULT_BRANCH_RULE,
  selectedWorkspace: null as string | null,
  shellOptions: [] as ShellOption[],
  shellPref: "auto",
  sidebarWidth: 300,
};

export function findProject(projectPath: string | null): Project | null {
  if (!projectPath) return null;
  return store.projects.find((p) => pathEq(p.path, projectPath)) ?? null;
}

export function findWorkspace(id: string | null): Workspace | null {
  return store.workspaces.find((w) => w.id === id) ?? null;
}

/** 解析工作空间中的成员记录，返回最新的 worktree 信息（不存在则 wt 为 null） */
export function resolveMembership(m: Membership): {
  wt: WorktreeInfo | null;
  project: Project | null;
} {
  const project = findProject(m.projectPath);
  const wt = project?.worktrees.find((w) => pathEq(w.path, m.worktreePath)) ?? null;
  return { wt, project };
}

// ---------- 持久化 ----------

export function buildState(): PersistedState {
  return {
    version: STATE_VERSION,
    projects: store.projects.map((p) => ({ path: p.path, name: p.name })),
    workspaces: store.workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      dir: w.dir,
      collapsed: w.collapsed,
      worktrees: w.worktrees,
    })),
    workspaceRoot: store.workspaceRoot,
    branchRule: store.branchRule,
    shell: store.shellPref,
    selectedWorkspace: store.selectedWorkspace,
    sidebarWidth: store.sidebarWidth,
  };
}

let persistTimer: number | undefined;

/** 防抖保存（300ms） */
export function persist() {
  window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    api.saveState(JSON.stringify(buildState())).catch(() => {});
  }, 300);
}

/** 立即保存（关闭窗口前 flush 用） */
export async function persistNow() {
  window.clearTimeout(persistTimer);
  try {
    await api.saveState(JSON.stringify(buildState()));
  } catch {
    /* ignore */
  }
}

/** 把磁盘上的 state.json 解析进 store（容忍旧版本/缺字段） */
export function loadStateFromDisk(raw: string | null) {
  if (!raw) return;
  try {
    const s = JSON.parse(raw) as Partial<PersistedState>;
    if (Array.isArray(s.projects)) {
      store.projects = s.projects
        .filter((x) => x && typeof x.path === "string")
        .map((x) => ({
          path: x.path,
          name: x.name || baseName(x.path),
          worktrees: [],
          error: null,
          loading: false,
        }));
    }
    if (Array.isArray(s.workspaces)) {
      store.workspaces = s.workspaces
        .filter((w) => w && typeof w.name === "string")
        .map((w) => ({
          id: typeof w.id === "string" && w.id ? w.id : crypto.randomUUID(),
          name: w.name,
          dir: typeof w.dir === "string" ? w.dir : "",
          collapsed: !!w.collapsed,
          worktrees: Array.isArray(w.worktrees)
            ? w.worktrees
                .filter(
                  (m) =>
                    m && typeof m.projectPath === "string" && typeof m.worktreePath === "string",
                )
                .map((m) => ({
                  projectPath: m.projectPath,
                  worktreePath: m.worktreePath,
                }))
            : [],
        }));
    }
    if (typeof s.workspaceRoot === "string") store.workspaceRoot = s.workspaceRoot;
    if (typeof s.branchRule === "string") store.branchRule = s.branchRule;
    if (typeof s.sidebarWidth === "number") {
      store.sidebarWidth = Math.min(560, Math.max(220, s.sidebarWidth));
    }
    if (typeof s.shell === "string") store.shellPref = s.shell;
    if (typeof s.selectedWorkspace === "string" || s.selectedWorkspace === null) {
      store.selectedWorkspace = s.selectedWorkspace ?? null;
    }
  } catch {
    /* 忽略损坏的配置文件 */
  }
}
