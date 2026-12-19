// 测试辅助：在临时目录创建两个测试仓库（demo-repo / demo-repo2，各含 main、dev 分支），
// 并为每个仓库创建裸远程 origin（<name>-origin.git）。远程 main 上额外有一个本地仓库尚未 fetch 的提交，
// 用于验证「从远程主分支拉取 worktree」确实会先 fetch。
// 同时写入应用初始状态（项目池包含两个仓库、工作空间为空、默认工作空间上级目录）。
// 用法: node tools/setup-test-repo.mjs
import { execFileSync } from "node:child_process";
import { rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const tempRoot = join(
  process.env.LOCALAPPDATA || join(process.env.USERPROFILE || "", "AppData", "Local"),
  "Temp",
  "wt-test",
);
const repoNames = ["demo-repo", "demo-repo2"];
const repoPaths = repoNames.map((n) => join(tempRoot, n));

for (let idx = 0; idx < repoNames.length; idx++) {
  const name = repoNames[idx];
  const repoPath = repoPaths[idx];
  const barePath = join(tempRoot, `${name}-origin.git`);
  const pusherPath = join(tempRoot, `${name}-pusher`);

  for (const p of [repoPath + ".worktrees", repoPath, barePath, pusherPath]) {
    rmSync(p, { recursive: true, force: true });
  }
  mkdirSync(repoPath, { recursive: true });
  const git = (...args) => execFileSync("git", args, { cwd: repoPath, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  writeFileSync(join(repoPath, "README.md"), "# demo repo\n");
  git("add", ".");
  git("commit", "-q", "-m", "init");
  git("branch", "dev");

  // 裸远程 origin
  mkdirSync(barePath, { recursive: true });
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", barePath], { stdio: "pipe" });
  git("remote", "add", "origin", barePath);
  git("push", "-q", "-u", "origin", "main");
  git("push", "-q", "origin", "dev");

  // 通过另一个克隆给远程 main 推一个新提交：本地仓库的 origin/main 尚未更新（验证 fetch 生效）
  execFileSync("git", ["clone", "-q", barePath, pusherPath], { stdio: "pipe" });
  const pgit = (...args) => execFileSync("git", args, { cwd: pusherPath, stdio: "pipe" });
  pgit("config", "user.email", "test@example.com");
  pgit("config", "user.name", "Test");
  writeFileSync(join(pusherPath, "remote-only.txt"), "最新远程提交\n");
  pgit("add", ".");
  pgit("commit", "-q", "-m", "remote main advance");
  pgit("push", "-q", "origin", "main");
  rmSync(pusherPath, { recursive: true, force: true });
}

// 写入应用 state.json，让应用启动时直接加载这两个仓库与默认的工作空间上级目录
const appData = process.env.APPDATA || join(process.env.USERPROFILE || "", "AppData", "Roaming");
const stateDir = join(appData, "com.shaoqing.workspace-deck");
mkdirSync(stateDir, { recursive: true });
const workspaceRoot = join(tempRoot, "workspaces");
rmSync(workspaceRoot, { recursive: true, force: true });
rmSync(join(tempRoot, "ws-root-2"), { recursive: true, force: true });
writeFileSync(
  join(stateDir, "state.json"),
  JSON.stringify({
    projects: repoPaths.map((p, i) => ({ path: p, name: repoNames[i] })),
    workspaces: [],
    workspaceRoot,
    shell: "auto",
    selectedWorkspace: null,
    sidebarWidth: 300,
  }),
);
console.log("test repos ready:", repoPaths.join(", "));
console.log("workspace root:", workspaceRoot);
