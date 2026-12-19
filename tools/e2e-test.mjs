// 端到端测试（主流程，工作空间目录模型）：
// 通过 WebView2 远程调试(CDP)驱动应用，不占用真实鼠标键盘。
// 覆盖：设置页（工作空间上级目录）、创建工作空间（自动生成子目录）、从项目入口添加 worktree 到工作空间、
//       工作空间终端（cwd=工作空间目录）、切换工作空间会话保活、运行 Claude、编辑工作空间目录、
//       真实 UI 删除 worktree（自动点击原生确认框）、持久化。
// 前提：先 node tools/setup-test-repo.mjs，再以 --remote-debugging-port=9222 启动应用。
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  run,
  JS_ANY_PROMPT,
  JS_ROWS,
  check,
  clickDialog,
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
const gitOut = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
const wsRootSeeded = join(tempRoot, "workspaces");
const wsRoot2 = join(tempRoot, "ws-root-2");

const jsFindRowClick = (selector, text) =>
  `(() => { const r = Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(x => x.textContent.includes(${JSON.stringify(text)})); if (!r) return false; r.click(); return true; })()`;

const main = async () => {
  const cdp = await connectCdp();
  const { waitFor, rowsText, focusTerminal, typeText, pressEnter, screenshot } = createHelpers(cdp, 20000);
  const clickWorkspace = (name) => cdp.eval(jsFindRowClick(".workspace-row", name));
  const openWorkspaceMenu = (name) =>
    cdp.eval(
      `(() => { const ws = Array.from(document.querySelectorAll('.workspace')).find(w => w.querySelector('.ws-name')?.textContent === ${JSON.stringify(name)}); if (!ws) return false; ws.querySelector('.workspace-row').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 })); return true; })()`,
    );
  const clickMenuAction = (action) =>
    cdp.eval(
      `(() => { const item = document.querySelector('#context-menu [data-menu-action="${action}"]'); if (!item) return false; item.click(); return true; })()`,
    );
  const clickWorkspaceAdd = async () => {
    // 选中工作空间 → 右键菜单 → 添加 worktree
    const ok = await cdp.eval(
      `(() => { const ws = document.querySelector('.workspace.selected'); if (!ws) return false; ws.querySelector('.workspace-row').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 })); return true; })()`,
    );
    if (!ok) return false;
    await sleep(120);
    return clickMenuAction("add-worktree");
  };
  const memberRows = () =>
    cdp.eval(
      `Array.from(document.querySelectorAll('.workspace.selected .worktree-row')).map(r => ({ name: r.querySelector('.wt-name')?.textContent, branch: r.querySelector('.wt-branch')?.textContent, path: r.dataset.path }))`,
    );
  const selectedWsName = () => cdp.eval(`document.querySelector('.workspace.selected .ws-name')?.textContent || ''`);

  // --- 1. 启动加载：侧边栏仅工作空间（无项目区 / 未分组） ---
  const loaded = await waitFor(`!!document.querySelector('.sidebar-list .empty-side')`, 25000);
  check("启动后侧边栏显示空状态提示", loaded);
  const labels = await cdp.eval(
    `Array.from(document.querySelectorAll('.section-label')).map(e => e.childNodes[0].textContent.trim())`,
  );
  info("侧边栏分组: " + JSON.stringify(labels));
  check(
    "侧边栏没有项目区和未分组（空状态时无任何列表）",
    labels.length === 0 &&
      (await cdp.eval(
        `document.querySelectorAll('.project-row, .project-list, .ungrouped, .worktree-row').length === 0`,
      )),
  );
  const repoPath = join(tempRoot, "demo-repo");
  const repo2Path = join(tempRoot, "demo-repo2");
  info("repoPath = " + repoPath);

  // --- 2. 设置页面：工作空间上级目录 ---
  await cdp.eval(`document.querySelector('#btn-settings').click(), true`);
  const settingsOpen = await waitFor(`!!document.querySelector('.settings-panel')`, 5000);
  check("设置页面打开", settingsOpen);
  const rootShown = await cdp.eval(`document.querySelector('#set-ws-root').value`);
  check("设置页显示已配置的工作空间上级目录", rootShown === wsRootSeeded, rootShown);
  const ruleShown = await cdp.eval(`document.querySelector('#set-branch-rule')?.value`);
  check("设置页含「分支名规则」（默认 feature-{code}）", ruleShown === "feature-{code}", ruleShown);
  await cdp.eval(`(() => { document.querySelector('#set-ws-root').value = ${JSON.stringify(wsRoot2)}; document.querySelector('#set-save').click(); return true; })()`);
  const settingsClosed = await waitFor(`!document.querySelector('.settings-panel')`, 5000);
  check("修改工作空间上级目录并保存", settingsClosed && existsSync(wsRoot2), wsRoot2);
  await sleep(500);
  const stateAfterSettings = JSON.parse(await cdp.eval(`window.__TAURI_INTERNALS__.invoke('load_state').then(s => s || '{}')`));
  check("新上级目录已持久化", stateAfterSettings.workspaceRoot === wsRoot2, stateAfterSettings.workspaceRoot);

  // --- 3. 新建工作空间：右上角「＋ 工作空间 ▾」菜单同时提供新建/打开；中文名称 + 随机编号目录 ---
  await cdp.eval(`document.querySelector('#btn-new-workspace').click(), true`);
  await sleep(150);
  const headerMenu = await cdp.eval(
    `(() => { const m = document.querySelector('#header-menu'); return { visible: !m.classList.contains('hidden'), items: Array.from(m.querySelectorAll('.menu-item')).map(i => i.textContent.trim()) }; })()`,
  );
  info("新建/打开菜单: " + JSON.stringify(headerMenu));
  check(
    "「＋ 工作空间 ▾」菜单把新建与打开已有放在一起",
    headerMenu.visible &&
      headerMenu.items.length === 2 &&
      headerMenu.items[0].includes("新建工作空间") &&
      headerMenu.items[1].includes("打开已有工作空间"),
    JSON.stringify(headerMenu),
  );
  await cdp.eval(`document.querySelector('#header-menu [data-header-action="new-workspace"]').click(), true`);
  check("菜单「新建工作空间…」打开弹窗", await waitFor(`!!document.querySelector('#ws-name')`, 5000));
  const codeDefault = await cdp.eval(`document.querySelector('#ws-code').value`);
  check("默认生成随机 6 位目录编号", /^\d{6}$/.test(codeDefault), codeDefault);
  await cdp.eval(`document.querySelector('#ws-name').focus(), true`);
  await cdp.send("Input.insertText", { text: "需求A" });
  await sleep(150);
  // 手动修改目录编号
  const wsDirA = join(wsRoot2, "ws-a");
  await cdp.eval(
    `(() => { const i = document.querySelector('#ws-code'); i.value = 'ws-a'; i.dispatchEvent(new Event('input', { bubbles: true })); return i.value; })()`,
  );
  const dirHintA = await cdp.eval(`document.querySelector('#ws-dir-hint').textContent`);
  info("目录预览: " + dirHintA);
  check("编号可手动修改，目录预览为 <上级目录>\\<编号>", dirHintA.includes(wsDirA));
  await cdp.eval(`document.querySelector('#ws-submit').click(), true`);
  const wsCreated = await waitFor(`document.querySelector('.workspace.selected .ws-name')?.textContent === '需求A'`, 10000);
  check("创建中文名工作空间并自动选中", wsCreated);
  check("工作空间目录（上级目录\\编号）已在磁盘创建", existsSync(wsDirA) && !existsSync(join(wsRoot2, "需求A")));
  check("终端自动打开且 cwd 为工作空间目录", await waitFor(JS_ANY_PROMPT, 20000));
  await sleep(800);
  await focusTerminal();
  await typeText("(Get-Location).Path");
  await pressEnter();
  const wsCwdOk = await waitFor(`(${JS_ROWS}).includes('ws-root-2') && (${JS_ROWS}).includes('ws-a')`, 8000);
  check("工作空间终端 cwd 为工作空间目录", wsCwdOk);
  const header1 = await cdp.eval(
    `({ name: document.querySelector('#wt-name').textContent, path: document.querySelector('#wt-path').textContent })`,
  );
  check("右侧标题栏显示工作空间名称与目录", header1.name === "需求A" && header1.path === wsDirA, JSON.stringify(header1));
  await typeText("echo wsA-hello");
  await pressEnter();
  await waitFor(`(${JS_ROWS}).includes('wsA-hello')`, 8000);

  // --- 4. 工作空间「＋」添加 worktree：选择 Git 仓库，从远程主分支拉取 ---
  const bareRepo1 = join(tempRoot, "demo-repo-origin.git");
  const bareRepo2 = join(tempRoot, "demo-repo2-origin.git");
  const remoteMain1 = gitOut(bareRepo1, "rev-parse", "main");
  const staleOriginMain1 = gitOut(repoPath, "rev-parse", "refs/remotes/origin/main");
  info(`远程 main=${remoteMain1.slice(0, 8)} 本地 origin/main（尚未 fetch）=${staleOriginMain1.slice(0, 8)}`);
  check("准备条件：远程 main 比本地 origin/main 新（验证确实 fetch）", remoteMain1 !== staleOriginMain1);

  // 工作空间操作已移入右键菜单
  check(
    "工作空间行不再有内联操作按钮",
    await cdp.eval(
      `document.querySelectorAll('.workspace-row [data-action="add-worktree"], .workspace-row [data-action="edit-workspace"], .workspace-row [data-action="remove-workspace"]').length === 0`,
    ),
  );
  await openWorkspaceMenu("需求A");
  await sleep(150);
  const menuInfo = await cdp.eval(
    `(() => { const m = document.querySelector('#context-menu'); return { visible: !m.classList.contains('hidden'), items: Array.from(m.querySelectorAll('.menu-item')).map(i => i.textContent.trim()) }; })()`,
  );
  info("右键菜单: " + JSON.stringify(menuInfo));
  check(
    "右键工作空间弹出菜单（打开目录 / 添加 worktree / 重命名 / 删除）",
    menuInfo.visible &&
      menuInfo.items.length === 4 &&
      menuInfo.items[0].includes("打开目录") &&
      menuInfo.items[1].includes("添加 worktree") &&
      menuInfo.items[2].includes("重命名") &&
      menuInfo.items[3].includes("删除工作空间"),
    JSON.stringify(menuInfo),
  );
  check(
    "标题栏已无「打开目录」按钮",
    await cdp.eval(`!document.querySelector('#btn-open-dir') && !document.querySelector('.main-actions')`),
  );
  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true`);
  await sleep(120);
  check("按 Esc 关闭右键菜单", await cdp.eval(`document.querySelector('#context-menu').classList.contains('hidden')`));
  check("右键菜单「添加 worktree」打开弹窗", (await clickWorkspaceAdd()) && (await waitFor(`!!document.querySelector('#wt-branch-name')`, 5000)));
  const modalTitle = await cdp.eval(`document.querySelector('.modal-title').textContent`);
  check("弹窗标题显示目标工作空间", modalTitle.includes("需求A"), modalTitle);
  const repoOpts = await cdp.eval(`Array.from(document.querySelectorAll('#wt-repo option')).map(o => o.textContent)`);
  check("弹窗可选择 Git 仓库目录（列出已知仓库）", repoOpts.length === 2 && repoOpts[0].startsWith("demo-repo"), JSON.stringify(repoOpts));
  const repoDefault = await cdp.eval(`document.querySelector('#wt-repo').value`);
  check("默认选中第一个仓库", repoDefault === repoPath, repoDefault);
  const dirDefault1 = await cdp.eval(`document.querySelector('#wt-dir').value`);
  check("worktree 目录默认为 <工作空间目录>\\demo-repo", dirDefault1 === join(wsDirA, "demo-repo"), dirDefault1);
  const branchDefault1 = await cdp.eval(`document.querySelector('#wt-branch-name').value`);
  check("默认分支名按分支名规则生成（feature-{code} → feature-ws-a）", branchDefault1 === "feature-ws-a", branchDefault1);
  await cdp.eval(`document.querySelector('#wt-branch-name').focus(), true`);
  await cdp.send("Input.insertText", { text: "feat-test-1" });
  await sleep(150);
  await cdp.eval(`document.querySelector('#wt-create').click(), true`);
  const added1 = await waitFor(
    `(() => { const m = Array.from(document.querySelectorAll('.workspace.selected .worktree-row')).find(r => r.querySelector('.wt-branch')?.textContent === 'feat-test-1'); return m && m.querySelector('.wt-name')?.textContent === 'demo-repo'; })()`,
    30000,
  );
  check("worktree 创建并加入工作空间", added1 && (await selectedWsName()) === "需求A");
  const wtDir1 = join(wsDirA, "demo-repo");
  check("worktree 目录位于工作空间目录下", existsSync(wtDir1) && existsSync(join(wtDir1, ".git")));
  check(
    "worktree 分支基于 fetch 后的远程主分支 origin/main",
    gitOut(wtDir1, "rev-parse", "--abbrev-ref", "HEAD") === "feat-test-1" &&
      gitOut(wtDir1, "rev-parse", "HEAD") === remoteMain1 &&
      gitOut(repoPath, "rev-parse", "refs/remotes/origin/main") === remoteMain1,
    `HEAD=${gitOut(wtDir1, "rev-parse", "--short", "HEAD")}`,
  );
  const upstreamOf = (dir) => {
    try {
      return gitOut(dir, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}");
    } catch {
      return "";
    }
  };
  check(
    "新分支不追踪基准远程分支（--no-track，上游为空）",
    upstreamOf(wtDir1) === "",
    upstreamOf(wtDir1),
  );
  check("工作空间标题栏 worktree 数量更新", (await cdp.eval(`document.querySelector('#wt-branch').textContent`)) === "1 个 worktree");

  // --- 5. 同一工作空间再添加项目2的 worktree（弹窗里切换仓库） ---
  await clickWorkspaceAdd();
  await waitFor(`!!document.querySelector('#wt-branch-name')`, 5000);
  await cdp.eval(
    `(() => { const s = document.querySelector('#wt-repo'); s.value = ${JSON.stringify(repo2Path)}; s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`,
  );
  await sleep(200);
  const dirDefault2 = await cdp.eval(`document.querySelector('#wt-dir').value`);
  check("切换弹窗中的仓库后目录默认 <工作空间目录>\\demo-repo2", dirDefault2 === join(wsDirA, "demo-repo2"), dirDefault2);
  await cdp.eval(`document.querySelector('#wt-branch-name').focus(), true`);
  await cdp.send("Input.insertText", { text: "feat-wt2" });
  await sleep(150);
  await cdp.eval(`document.querySelector('#wt-create').click(), true`);
  const added2 = await waitFor(
    `(() => { const rows = Array.from(document.querySelectorAll('.workspace.selected .worktree-row')); return rows.length === 2 && rows.some(r => r.querySelector('.wt-branch')?.textContent === 'feat-wt2' && r.querySelector('.wt-name')?.textContent === 'demo-repo2'); })()`,
    30000,
  );
  const mRows = await memberRows();
  info("工作空间成员: " + JSON.stringify(mRows.map((m) => m.name + "/" + m.branch)));
  check("工作空间包含两个项目的 worktree", added2 && mRows.length === 2 && existsSync(join(wsDirA, "demo-repo2")));
  const remoteMain2 = gitOut(bareRepo2, "rev-parse", "main");
  check(
    "项目2 worktree 同样基于其远程主分支",
    gitOut(join(wsDirA, "demo-repo2"), "rev-parse", "HEAD") === remoteMain2,
  );
  check("工作空间标题栏 worktree 数量更新为 2", (await cdp.eval(`document.querySelector('#wt-branch').textContent`)) === "2 个 worktree");
  const labels2 = await cdp.eval(
    `Array.from(document.querySelectorAll('.section-label')).map(e => e.childNodes[0].textContent.trim())`,
  );
  check(
    "侧边栏仅有「工作空间」一个区块（无未分组 / 项目区）",
    labels2.length === 1 &&
      labels2[0] === "工作空间" &&
      (await cdp.eval(`document.querySelectorAll('.ungrouped, .project-row, .project-list').length === 0`)),
    JSON.stringify(labels2),
  );

  // --- 6. 工作空间折叠交互 + 切换工作空间会话保活 ---
  // 新建第二个工作空间 需求B（默认随机编号目录，不手动改；自动选中并打开终端）
  await cdp.eval(`document.querySelector('#btn-new-workspace').click(), true`);
  await sleep(120);
  await cdp.eval(`document.querySelector('#header-menu [data-header-action="new-workspace"]').click(), true`);
  await waitFor(`!!document.querySelector('#ws-name')`, 5000);
  const codeB = await cdp.eval(`document.querySelector('#ws-code').value`);
  await cdp.eval(`document.querySelector('#ws-name').focus(), true`);
  await cdp.send("Input.insertText", { text: "需求B" });
  await sleep(150);
  await cdp.eval(`document.querySelector('#ws-submit').click(), true`);
  const wsBSelected = await waitFor(`document.querySelector('.workspace.selected .ws-name')?.textContent === '需求B'`, 10000);
  const wsDirB = join(wsRoot2, codeB);
  check("创建第二个工作空间「需求B」（随机编号目录）并自动选中", wsBSelected && /^\d{6}$/.test(codeB) && existsSync(wsDirB), `code=${codeB}`);
  check("需求B 终端打开", await waitFor(JS_ANY_PROMPT, 20000));
  await sleep(700);
  await focusTerminal();
  await typeText("echo wsB-hello");
  await pressEnter();
  await waitFor(`(${JS_ROWS}).includes('wsB-hello')`, 8000);
  // 切回 需求A：旧会话仍在
  await clickWorkspace("需求A");
  await sleep(700);
  const backA = await rowsText();
  check("切回需求A：工作空间终端输出仍在（会话保活）", backA.includes("wsA-hello"));
  await focusTerminal();
  await typeText("echo wsA-again");
  await pressEnter();
  await waitFor(`(${JS_ROWS}).includes('wsA-again')`, 8000);
  const backA2 = await rowsText();
  check("切回需求A后终端仍可交互", (backA2.match(/wsA-hello/g) || []).length >= 1 && backA2.includes("wsA-again"));
  await clickWorkspace("需求B");
  await sleep(600);
  check("切回需求B：其终端输出仍在", (await rowsText()).includes("wsB-hello"));

  // --- 7. worktree 操作在右键菜单里；真实 UI 删除 worktree（原生确认框自动点「确认」） ---
  const wtPath2 = join(wsDirA, "demo-repo2");
  const wtPath1 = join(wsDirA, "demo-repo");
  check(
    "worktree 成员行不再有内联操作按钮",
    await cdp.eval(
      `document.querySelectorAll('.worktree-row [data-action="ungroup-worktree"], .worktree-row [data-action="remove-worktree"]').length === 0`,
    ),
  );
  const openWtMenu = (wtPath) =>
    cdp.eval(
      `(() => { const row = Array.from(document.querySelectorAll('.worktree-row')).find(r => r.dataset.path === ${JSON.stringify(wtPath)}); if (!row) return false; row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 })); return true; })()`,
    );
  const clickWtMenu = (action) =>
    cdp.eval(
      `(() => { const item = document.querySelector('#worktree-menu [data-wt-action="${action}"]'); if (!item) return false; item.click(); return true; })()`,
    );
  await openWtMenu(wtPath2);
  await sleep(150);
  const wtMenuInfo = await cdp.eval(
    `(() => { const m = document.querySelector('#worktree-menu'); return { visible: !m.classList.contains('hidden'), items: Array.from(m.querySelectorAll('.menu-item:not(.hidden)')).map(i => i.textContent.trim()) }; })()`,
  );
  info("worktree 右键菜单: " + JSON.stringify(wtMenuInfo));
  check(
    "右键 worktree 弹出菜单（VS Code / IDEA 打开 / 移出工作空间 / 删除 worktree）",
    wtMenuInfo.visible &&
      wtMenuInfo.items.length === 4 &&
      wtMenuInfo.items[0].includes("VS Code") &&
      wtMenuInfo.items[1].includes("IntelliJ IDEA") &&
      wtMenuInfo.items[2].includes("移出工作空间") &&
      wtMenuInfo.items[3].includes("删除 worktree"),
    JSON.stringify(wtMenuInfo),
  );
  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true`);
  const dlg1 = clickDialog("yes");
  await openWtMenu(wtPath2);
  await sleep(120);
  await clickWtMenu("remove-worktree");
  info("确认框 1: " + (await dlg1));
  const removed2 = await waitFor(
    `!Array.from(document.querySelectorAll('.worktree-row')).some(r => r.dataset.path === ${JSON.stringify(wtPath2)})`,
    15000,
  );
  check("删除项目2 worktree 后从工作空间消失", removed2 && !existsSync(wtPath2));
  const dlg2 = clickDialog("yes");
  await openWtMenu(wtPath1);
  await sleep(120);
  await clickWtMenu("remove-worktree");
  info("确认框 2: " + (await dlg2));
  const removed1 = await waitFor(
    `!Array.from(document.querySelectorAll('.worktree-row')).some(r => r.dataset.path === ${JSON.stringify(wtPath1)})`,
    15000,
  );
  check("删除项目1 worktree 后工作空间为空", removed1 && !existsSync(wtPath1));
  const fsCount = await cdp.eval(
    `window.__TAURI_INTERNALS__.invoke('list_worktrees', { repoPath: ${JSON.stringify(repoPath)} }).then(l => l.length).catch(e => 'err:' + e)`,
  );
  check("git worktree 列表只剩主工作区", fsCount === 1, `count=${fsCount}`);
  check("工作空间目录本身保留", existsSync(wsDirA));
  check("当前选中的需求B终端不受影响", (await selectedWsName()) === "需求B" && (await rowsText()).includes("wsB-hello"));

  // --- 8. 编辑已有工作空间：右键菜单「重命名…」，只能改名，不能改目录 ---
  await clickWorkspace("需求B");
  await sleep(400);
  await openWorkspaceMenu("需求B");
  await sleep(120);
  await clickMenuAction("edit-workspace");
  check("编辑工作空间弹窗打开", await waitFor(`!!document.querySelector('#ws-name')`, 5000));
  const editVals = await cdp.eval(
    `({ name: document.querySelector('#ws-name').value, hasCodeInput: !!document.querySelector('#ws-code'), hasRandomBtn: !!document.querySelector('#ws-code-random'), dirText: document.querySelector('.modal .fixed-field .mi-path')?.textContent || '' })`,
  );
  check(
    "编辑弹窗仅可改名：回填名称，目录只读展示且无编号输入",
    editVals.name === "需求B" && !editVals.hasCodeInput && !editVals.hasRandomBtn && editVals.dirText === wsDirB,
    JSON.stringify(editVals),
  );
  await cdp.eval(
    `(() => { const i = document.querySelector('#ws-name'); i.value = '需求B-改'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#ws-submit').click(); return true; })()`,
  );
  const renamed = await waitFor(
    `document.querySelector('.workspace.selected .ws-name')?.textContent === '需求B-改' && document.querySelector('#wt-name')?.textContent === '需求B-改' && !document.querySelector('#ws-name')`,
    10000,
  );
  await sleep(400);
  const afterEdit = await cdp.eval(
    `({ path: document.querySelector('#wt-path')?.textContent || '', rows: document.querySelector('.term-pane:not(.hidden) .xterm-rows')?.innerText || '' })`,
  );
  check(
    "改名保存后标题栏与侧边栏更新，目录与终端不变",
    renamed && afterEdit.path === wsDirB && afterEdit.rows.includes("wsB-hello") && existsSync(wsDirB),
    JSON.stringify({ path: afterEdit.path }),
  );

  // --- 9. 持久化 ---
  await sleep(800);
  const stateRaw = await cdp.eval(`window.__TAURI_INTERNALS__.invoke('load_state').then(s => s || '')`);
  const state = JSON.parse(stateRaw || "{}");
  const okState =
    state.projects?.length === 2 &&
    state.workspaceRoot === wsRoot2 &&
    state.workspaces?.length === 2 &&
    state.workspaces[0].name === "需求A" &&
    state.workspaces[0].dir === wsDirA &&
    state.workspaces[0].worktrees.length === 0 &&
    state.branchRule === "feature-{code}" &&
    state.workspaces[1].name === "需求B-改" &&
    state.workspaces[1].dir === wsDirB &&
    state.selectedWorkspace === state.workspaces[1].id &&
    state.shell === "auto";
  check(
    "状态已持久化（项目池 / 工作空间含目录 / 上级目录 / 选中工作空间）",
    okState,
    JSON.stringify({
      root: state.workspaceRoot,
      wss: state.workspaces?.map((w) => ({ name: w.name, dir: w.dir, wts: w.worktrees?.length })),
      selected: state.selectedWorkspace,
    }),
  );

  await screenshot("shot-e2e-final.png");

  summary();
  cdp.ws.close();
};

run(main);
