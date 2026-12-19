// 端到端测试：打开已有工作空间
// 覆盖：在磁盘上构造已有工作空间目录（含两个项目的 git worktree + 非 git 子目录）→
//       弹窗输入目录自动扫描并恢复成员 → 中文改名打开 → 终端 cwd 正确 → 重复打开提示并选中 →
//       空目录作为空工作空间打开 → 无效目录扫描报错
// 前提：应用以 --remote-debugging-port=9222 启动；此前三套测试已运行（存在 需求A/需求B/需求C 工作空间）
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  run,
  JS_ANY_PROMPT,
  JS_ROWS,
  check,
  connectCdp,
  createHelpers,
  info,
  sleep,
  summary,
} from "./e2e-lib.mjs";

const tempRoot = join(
  process.env.LOCALAPPDATA || join(process.env.USERPROFILE || "", "AppData", "Local"),
  "Temp",
  "wt-test",
);
const wsRoot2 = join(tempRoot, "ws-root-2");
const repoPath = join(tempRoot, "demo-repo");
const repo2Path = join(tempRoot, "demo-repo2");
const importDir = join(wsRoot2, "100001");
const emptyDir = join(wsRoot2, "100002");
const gitOut = (cwd, ...args) =>
  execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();

// 预先在磁盘上构造一个「已有」的工作空间目录（不在应用状态里）
for (const p of [importDir, emptyDir]) {
  if (existsSync(p)) {
    execFileSync("cmd", ["/c", "rmdir", "/s", "/q", p], { stdio: "pipe" });
  }
  mkdirSync(p, { recursive: true });
}
gitOut(repoPath, "worktree", "add", "-b", "feat-open-1", join(importDir, "demo-repo"), "main");
gitOut(repo2Path, "worktree", "add", "-b", "feat-open-2", join(importDir, "demo-repo2"), "main");
mkdirSync(join(importDir, "notes"), { recursive: true });
writeFileSync(join(importDir, "notes", "readme.txt"), "not a repo\n");

const main = async () => {
  const cdp = await connectCdp();
  const { waitFor, rowsText, typeText, pressEnter } = createHelpers(cdp);
  const setInput = (selector, value) =>
    cdp.eval(
      `(() => { const i = document.querySelector(${JSON.stringify(selector)}); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); return i.value; })()`,
    );
  const clickOpenWorkspace = async () => {
    // 右上角「＋ 工作空间 ▾」菜单 → 打开已有工作空间…
    const opened = await cdp.eval(`(() => { const b = document.querySelector('#btn-new-workspace'); if (!b) return false; b.click(); return true; })()`);
    if (!opened) return false;
    await sleep(120);
    return cdp.eval(
      `(() => { const i = document.querySelector('#header-menu [data-header-action="open-workspace"]'); if (!i) return false; i.click(); return true; })()`,
    );
  };

  const ready = await waitFor(`document.querySelectorAll('.workspace-row').length >= 3`, 15000);
  if (!ready) throw new Error("工作空间列表未加载");

  // ===== 1. 打开已有工作空间：输入目录 → 自动扫描恢复成员 → 改名后打开 =====
  check("通过右上角「＋ 工作空间 ▾」菜单打开已有工作空间", await clickOpenWorkspace());
  check("打开弹窗出现", await waitFor(`!!document.querySelector('#open-dir')`, 5000));
  const idleHint = await cdp.eval(`document.querySelector('#open-scan-result').textContent`);
  check("初始提示填写/选择目录后自动扫描", idleHint.includes("自动扫描"));
  await setInput("#open-dir", importDir);
  const nameAuto = await cdp.eval(`document.querySelector('#open-name').value`);
  check("名称默认取目录名", nameAuto === "100001", nameAuto);
  const scanned = await waitFor(`document.querySelectorAll('.scan-item').length === 2`, 10000);
  const scanItems = await cdp.eval(
    `Array.from(document.querySelectorAll('.scan-item')).map(i => ({ proj: i.querySelector('.scan-proj')?.textContent, branch: i.querySelector('.scan-branch')?.textContent }))`,
  );
  const scanCount = await cdp.eval(`document.querySelector('#open-count').textContent`);
  info("扫描结果: " + JSON.stringify(scanItems));
  check(
    "自动扫描出两个项目的 worktree（忽略非 git 子目录）",
    scanned &&
      scanCount === "2" &&
      scanItems[0].proj === "demo-repo" &&
      scanItems[0].branch === "feat-open-1" &&
      scanItems[1].proj === "demo-repo2" &&
      scanItems[1].branch === "feat-open-2",
    JSON.stringify(scanItems),
  );
  await setInput("#open-name", "已有需求");
  await cdp.eval(`document.querySelector('#open-submit').click(), true`);
  const opened = await waitFor(
    `document.querySelector('.workspace.selected .ws-name')?.textContent === '已有需求' && !document.querySelector('#open-dir')`,
    15000,
  );
  check("打开已有工作空间并自动选中", opened);
  check("终端自动打开且 cwd 为导入的工作空间目录", await waitFor(JS_ANY_PROMPT, 20000));
  await sleep(800);
  await cdp.eval(
    `(() => { const ta = document.querySelector('.term-pane:not(.hidden) .xterm-helper-textarea'); if (ta) ta.focus(); return !!ta; })()`,
  );
  await typeText("(Get-Location).Path");
  await pressEnter();
  const cwdOk = await waitFor(`(${JS_ROWS}).includes('100001')`, 8000);
  check("终端 cwd 正确", cwdOk);
  const memberRows = await cdp.eval(
    `Array.from(document.querySelectorAll('.workspace.selected .worktree-row')).map(r => r.querySelector('.wt-name')?.textContent + '/' + r.querySelector('.wt-branch')?.textContent)`,
  );
  info("恢复的成员: " + JSON.stringify(memberRows));
  check(
    "工作空间成员恢复为检测到的两个 worktree",
    memberRows.length === 2 && memberRows.includes("demo-repo/feat-open-1") && memberRows.includes("demo-repo2/feat-open-2"),
  );
  const header = await cdp.eval(
    `({ name: document.querySelector('#wt-name').textContent, count: document.querySelector('#wt-branch').textContent, path: document.querySelector('#wt-path').textContent })`,
  );
  check("标题栏显示名称/数量/目录", header.name === "已有需求" && header.count === "2 个 worktree" && header.path === importDir, JSON.stringify(header));
  await sleep(600);
  const state = JSON.parse(await cdp.eval(`window.__TAURI_INTERNALS__.invoke('load_state').then(s => s || '{}')`));
  const wsSaved = state.workspaces?.find((w) => w.name === "已有需求");
  check(
    "导入的工作空间已持久化（目录 + 2 个成员）",
    !!wsSaved && wsSaved.dir === importDir && wsSaved.worktrees.length === 2,
    JSON.stringify({ dir: wsSaved?.dir, wts: wsSaved?.worktrees?.length }),
  );

  // ===== 2. 重复打开同一目录：提示并选中已有工作空间 =====
  const beforeCount = await cdp.eval(`document.querySelectorAll('.workspace-row').length`);
  await clickOpenWorkspace();
  await waitFor(`!!document.querySelector('#open-dir')`, 5000);
  await setInput("#open-dir", importDir);
  await waitFor(`document.querySelectorAll('.scan-item').length === 2`, 10000);
  await cdp.eval(`document.querySelector('#open-submit').click(), true`);
  const dupClosed = await waitFor(`!document.querySelector('#open-dir')`, 8000);
  await sleep(400);
  const toastText = await cdp.eval(
    `(() => { const ts = document.querySelectorAll('.toast'); return ts.length ? ts[ts.length - 1].textContent : ''; })()`,
  );
  const afterCount = await cdp.eval(`document.querySelectorAll('.workspace-row').length`);
  info("重复打开提示: " + JSON.stringify(toastText));
  check(
    "重复打开已存在的工作空间：不重复添加，提示并选中",
    dupClosed && beforeCount === afterCount && toastText.includes("已在列表中") && (await cdp.eval(`document.querySelector('.workspace.selected .ws-name')?.textContent`) === "已有需求"),
  );

  // ===== 3. 打开没有 worktree 的已有目录：作为空工作空间打开 =====
  await clickOpenWorkspace();
  await waitFor(`!!document.querySelector('#open-dir')`, 5000);
  await setInput("#open-dir", emptyDir);
  const emptyWarn = await waitFor(
    `(document.querySelector('#open-scan-result')?.textContent || '').includes('未在该目录下检测到')`,
    8000,
  );
  check("空目录扫描提示未检测到 worktree", emptyWarn);
  await cdp.eval(`document.querySelector('#open-submit').click(), true`);
  const emptyOpened = await waitFor(
    `document.querySelector('.workspace.selected .ws-name')?.textContent === '100002' && !!document.querySelector('.workspace.selected .ws-empty')`,
    15000,
  );
  check("空目录作为空工作空间打开并显示占位", emptyOpened);
  check("空工作空间终端自动打开", await waitFor(JS_ANY_PROMPT, 20000));

  // ===== 4. 无效目录扫描报错 =====
  await clickOpenWorkspace();
  await waitFor(`!!document.querySelector('#open-dir')`, 5000);
  await setInput("#open-dir", join(emptyDir, "not-exist"));
  const invalidShown = await waitFor(
    `(document.querySelector('#open-scan-result')?.textContent || '').includes('无法扫描该目录')`,
    8000,
  );
  check("无效目录扫描时显示错误提示", invalidShown);
  await cdp.eval(`document.querySelector('#open-cancel').click(), true`);
  check("取消关闭弹窗", await waitFor(`!document.querySelector('#open-dir')`, 5000));

  summary();
  cdp.ws.close();
};

run(main);
