// 端到端测试：真实 UI 的「删除 worktree」流程（自动点击原生确认框）
// 覆盖：普通移除、脏 worktree（先失败→强制确认→强制移除）、工作空间成员同步清理、工作空间终端不受影响
// 前提：应用以 --remote-debugging-port=9222 启动；此前 e2e-test.mjs 已运行
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  run,
  JS_ANY_PROMPT,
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
const wsRoot2 = join(tempRoot, "ws-root-2");
const repoPath = join(tempRoot, "demo-repo");


const main = async () => {
  const cdp = await connectCdp();
  const { waitFor } = createHelpers(cdp);
  const clickWorkspaceAdd = async () => {
    // 选中工作空间 → 右键菜单 → 添加 worktree
    const ok = await cdp.eval(
      `(() => { const ws = document.querySelector('.workspace.selected'); if (!ws) return false; ws.querySelector('.workspace-row').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 })); return true; })()`,
    );
    if (!ok) return false;
    await sleep(120);
    return cdp.eval(
      `(() => { const item = document.querySelector('#context-menu [data-menu-action="add-worktree"]'); if (!item) return false; item.click(); return true; })()`,
    );
  };
  const clickRemoveBtn = async (wtPath) => {
    // worktree 行右键菜单 → 删除 worktree
    const ok = await cdp.eval(
      `(() => { const row = Array.from(document.querySelectorAll('.worktree-row')).find(r => r.dataset.path === ${JSON.stringify(wtPath)}); if (!row) return false; row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 })); return true; })()`,
    );
    if (!ok) return false;
    await sleep(120);
    return cdp.eval(
      `(() => { const item = document.querySelector('#worktree-menu [data-wt-action="remove-worktree"]'); if (!item) return false; item.click(); return true; })()`,
    );
  };
  const selectedWsName = () => cdp.eval(`document.querySelector('.workspace.selected .ws-name')?.textContent || ''`);

  // ===== 初始状态 =====
  check(
    "初始侧边栏只有工作空间（无 worktree 行、无未分组）",
    await waitFor(
      `document.querySelectorAll('.workspace-row').length >= 2 && document.querySelectorAll('.worktree-row, .ungrouped').length === 0`,
      15000,
    ),
  );

  // 新建工作空间 需求C（随机编号目录，自动选中并打开终端）
  await cdp.eval(`document.querySelector('#btn-new-workspace').click(), true`);
  await sleep(120);
  await cdp.eval(`document.querySelector('#header-menu [data-header-action="new-workspace"]').click(), true`);
  await waitFor(`!!document.querySelector('#ws-name')`, 5000);
  const codeC = await cdp.eval(`document.querySelector('#ws-code').value`);
  await cdp.eval(`document.querySelector('#ws-name').focus(), true`);
  await cdp.send("Input.insertText", { text: "需求C" });
  await sleep(200);
  await cdp.eval(`document.querySelector('#ws-submit').click(), true`);
  const wsDirC = join(wsRoot2, codeC);
  const wsCSelected = await waitFor(`document.querySelector('.workspace.selected .ws-name')?.textContent === '需求C'`, 10000);
  check("新建工作空间「需求C」（随机编号目录）并自动选中", wsCSelected && /^\d{6}$/.test(codeC) && existsSync(wsDirC), `code=${codeC}`);
  check("需求C 终端自动打开", await waitFor(JS_ANY_PROMPT, 20000));

  // ===== A. 普通移除：工作空间 ＋ 添加 → 真实 UI 点击删除 → 原生确认框（确认） =====
  await clickWorkspaceAdd();
  await waitFor(`!!document.querySelector('#wt-branch-name')`, 5000);
  const modalTitle = await cdp.eval(`document.querySelector('.modal-title').textContent`);
  check("工作空间「需求C」＋ 打开添加 worktree 弹窗", modalTitle.includes("需求C"), modalTitle);
  const repoDefault = await cdp.eval(`document.querySelector('#wt-repo').value`);
  check("弹窗默认选中仓库 demo-repo", repoDefault === repoPath, repoDefault);
  await cdp.eval(`document.querySelector('#wt-branch-name').focus(), true`);
  await cdp.send("Input.insertText", { text: "feat-remove-test" });
  await sleep(150);
  await cdp.eval(`document.querySelector('#wt-create').click(), true`);
  const wtPathA = join(wsDirC, "demo-repo");
  const addedA = await waitFor(
    `(() => { const m = Array.from(document.querySelectorAll('.workspace.selected .worktree-row')).find(r => r.querySelector('.wt-branch')?.textContent === 'feat-remove-test'); return !!m; })()`,
    30000,
  );
  check("worktree 从远程主分支创建在需求C 目录下并加入工作空间", addedA && existsSync(wtPathA));

  const dlg1 = clickDialog("yes");
  await clickRemoveBtn(wtPathA);
  info("确认框 1: " + (await dlg1));
  const removedA = await waitFor(
    `!Array.from(document.querySelectorAll('.worktree-row')).some(r => r.dataset.path === ${JSON.stringify(wtPathA)}) && !!document.querySelector('.workspace.selected .ws-empty')`,
    15000,
  );
  check("移除成功后工作空间变为空并显示占位", removedA && !existsSync(wtPathA));
  const fsA = await cdp.eval(
    `window.__TAURI_INTERNALS__.invoke('list_worktrees', { repoPath: ${JSON.stringify(repoPath)} }).then(l => l.length).catch(e => 'err:' + e)`,
  );
  check("git worktree 列表只剩主工作区", fsA === 1, `count=${fsA}`);
  check("选中与终端不受影响（需求C 仍选中且有终端）", (await selectedWsName()) === "需求C" && (await cdp.eval(`!!document.querySelector('.term-pane:not(.hidden) .xterm-rows')`)));
  check("工作空间目录保留、worktree 子目录已删除", existsSync(wsDirC) && !existsSync(wtPathA));

  // ===== B. 脏 worktree：第一次移除失败 → 强制确认 → 强制移除 =====
  await clickWorkspaceAdd();
  await waitFor(`!!document.querySelector('#wt-branch-name')`, 5000);
  await cdp.eval(`document.querySelector('#wt-branch-name').focus(), true`);
  await cdp.send("Input.insertText", { text: "feat-dirty" });
  await sleep(150);
  await cdp.eval(`document.querySelector('#wt-create').click(), true`);
  const addedB = await waitFor(
    `(() => { const m = Array.from(document.querySelectorAll('.workspace.selected .worktree-row')).find(r => r.querySelector('.wt-branch')?.textContent === 'feat-dirty'); return !!m && document.querySelectorAll('.worktree-row').length >= 1; })()`,
    30000,
  );
  check("向「需求C」添加 feat-dirty", addedB);
  const wtPathB = join(wsDirC, "demo-repo");
  writeFileSync(join(wtPathB, "untracked-dirty.txt"), "dirty\n");
  info("已写入未跟踪文件: " + join(wtPathB, "untracked-dirty.txt"));

  const dlg2 = clickDialog("yes"); // 确认「删除 worktree」
  await clickRemoveBtn(wtPathB);
  info("确认框 2: " + (await dlg2));
  const dlg3 = clickDialog("yes"); // 删除失败后弹出的「强制移除」确认框
  info("确认框 3: " + (await dlg3));
  const removedB = await waitFor(
    `!Array.from(document.querySelectorAll('.worktree-row')).some(r => r.dataset.path === ${JSON.stringify(wtPathB)})`,
    15000,
  );
  check("脏 worktree 经强制确认后移除成功", removedB && !existsSync(wtPathB));
  const fsB = await cdp.eval(
    `window.__TAURI_INTERNALS__.invoke('list_worktrees', { repoPath: ${JSON.stringify(repoPath)} }).then(l => l.length).catch(e => 'err:' + e)`,
  );
  check("强制移除后 git worktree 列表只剩主工作区", fsB === 1, `count=${fsB}`);
  const wsCEmpty = await cdp.eval(
    `(() => { const ws = document.querySelector('.workspace.selected'); return !!ws.querySelector('.ws-empty') && ws.querySelector('.ws-count')?.textContent === '0'; })()`,
  );
  check("工作空间「需求C」成员记录同步清空", wsCEmpty);

  summary();
  cdp.ws.close();
};

run(main);
