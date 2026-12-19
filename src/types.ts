/** 领域类型定义（前后端数据模型） */

export interface RepoInfo {
  path: string;
  name: string;
}

export interface WorktreeInfo {
  path: string;
  head: string;
  branch: string | null;
  isMain: boolean;
  bare: boolean;
  detached: boolean;
  locked: boolean;
  prunable: boolean;
}

export interface ShellOption {
  id: string;
  label: string;
}

/** 扫描已有工作空间目录时识别到的 worktree */
export interface ScannedWorktree {
  path: string;
  projectPath: string;
  projectName: string;
  branch: string;
}

/** 已添加到内部仓库列表的 Git 仓库 */
export interface Project {
  path: string;
  name: string;
  worktrees: WorktreeInfo[];
  error: string | null;
  loading: boolean;
}

/** 工作空间内的一条 worktree 归属记录 */
export interface Membership {
  projectPath: string;
  worktreePath: string;
}

/** 工作空间 = 一个需求，对应磁盘上的一个真实目录 */
export interface Workspace {
  id: string;
  name: string;
  /** 工作空间目录（终端工作目录，worktree 默认建在它下面） */
  dir: string;
  collapsed: boolean;
  worktrees: Membership[];
}

/** 持久化到 state.json 的结构 */
export interface PersistedState {
  version?: number;
  projects: { path: string; name: string }[];
  workspaces: {
    id: string;
    name: string;
    dir?: string;
    collapsed?: boolean;
    worktrees?: Membership[];
  }[];
  workspaceRoot: string;
  /** 新增 worktree 时默认分支名规则（占位符：{code} 工作空间目录编号 / {repo} 仓库名 / {name} 工作空间名） */
  branchRule: string;
  shell: string;
  selectedWorkspace: string | null;
  sidebarWidth: number;
}
