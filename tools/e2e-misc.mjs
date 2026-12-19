// 端到端测试（补充）：不同 Shell（Git Bash / cmd）终端 + 分支冲突报错 + 外部删除后的失效成员移出
// 前提：应用以 --remote-debugging-port=9222 启动；此前 e2e-test / e2e-remove 已运行
//        （存在工作空间「需求A」「需求B」「需求C」，均为空，仅有主 worktree）
import { existsSync } from "node:fs";
import { join } from "node:path";
import { JS_ANY_PROMPT, JS_ROWS, check, connectCdp, createHelpers, info, run, sleep, summary } from "./e2e-lib.mjs";

const tempRoot = join(
  process.env.LOCALAPPDATA || join(process.env.USERPROFILE || "", "AppData", "Local"),
  "Temp",
  "wt-test",
);
const wsRoot2 = join(tempRoot, "ws-root-2");
// e2e-test.mjs 创建「需求A」时手动把目录编号改成了 ws-a
const wsDirA = join(wsRoot2, "ws-a");
const repoPath = join(tempRoot, "demo-repo");

const main = async () => {
  const cdp = await connectCdp();
  const { waitFor, rowsText, focusTerminal, typeText, pressEnter, tabCount } = createHelpers(cdp);

  // 选中工作空间「需求A」→ 打开终端（点击行会同时折叠列表，再用小三角展开）
  const ready = await waitFor(`document.querySelectorAll('.workspace-row').length >= 3`, 15000);
  if (!ready) throw new Error("工作空间列表未加载");
  await cdp.eval(
    `(() => { const r = Array.from(document.querySelectorAll('.workspace-row')).find(x => x.querySelector('.ws-name')?.textContent === '需求A'); r.click(); return true; })()`,
  );
  check("选中工作空间「需求A」打开终端", await waitFor(JS_ANY_PROMPT, 20000));
  if (await cdp.eval(`!document.querySelector('.workspace.selected .worktree-list')`)) {
    await cdp.eval(
      `document.querySelector('.workspace.selected .workspace-row [data-action="toggle-workspace"]').click(), true`,
    );
    await sleep(250);
  }

  // ===== 1. 终端 Shell 设置位于设置页面；切换 Shell 新建终端并执行命令 =====
  check(
    "侧边栏已无 Shell 选择（Shell 移到设置页）",
    await cdp.eval(`!document.querySelector('#shell-select') && !document.querySelector('.side-footer')`),
  );
  await cdp.eval(`document.querySelector('#btn-settings').click(), true`);
  await waitFor(`!!document.querySelector('.settings-panel')`, 5000);
  const settingsShells = await cdp.eval(
    `({ value: document.querySelector('#set-shell')?.value, opts: Array.from(document.querySelectorAll('#set-shell option')).map(o => o.value) })`,
  );
  check(
    "设置页包含「终端 Shell」选项",
    settingsShells.opts.includes("gitbash") && settingsShells.opts.includes("cmd") && settingsShells.value === "auto",
    JSON.stringify(settingsShells),
  );
  // 修改分支名规则为自定义模板（含 {repo} 与 {code}）并保存
  await cdp.eval(
    `(() => { document.querySelector('#set-branch-rule').value = 'feature/{repo}-{code}'; document.querySelector('#set-save').click(); return true; })()`,
  );
  await waitFor(`!document.querySelector('.settings-panel')`, 5000);
  await sleep(400);
  const ruleSaved = await cdp.eval(`window.__TAURI_INTERNALS__.invoke('load_state').then(s => JSON.parse(s || '{}').branchRule || '')`);
  check("设置页可修改分支名规则并持久化", ruleSaved === "feature/{repo}-{code}", ruleSaved);

  async function setShellViaSettings(shell) {
    await cdp.eval(`document.querySelector('#btn-settings').click(), true`);
    await waitFor(`!!document.querySelector('.settings-panel')`, 5000);
    await cdp.eval(
      `(() => { document.querySelector('#set-shell').value = ${JSON.stringify(shell)}; document.querySelector('#set-save').click(); return true; })()`,
    );
    await waitFor(`!document.querySelector('.settings-panel')`, 5000);
    await sleep(250);
  }

  for (const shell of ["gitbash", "cmd"]) {
    await setShellViaSettings(shell);
    const before = await tabCount();
    await cdp.eval(`document.querySelector('#tab-add').click(), true`);
    const tabAdded = await waitFor(`document.querySelectorAll('#tabs-bar .tab').length === ${before + 1}`, 5000);
    const promptOk = await waitFor(JS_ANY_PROMPT, 15000);
    const prompt = (await rowsText()).trim().slice(0, 70).replace(/\s+/g, " ");
    check(`Shell [${shell}] 启动并显示提示符`, tabAdded && promptOk, JSON.stringify(prompt));
    await sleep(500);
    await focusTerminal();
    const marker = `shell-ok-${shell}`;
    await typeText(`echo ${marker}`);
    await pressEnter();
    const ok = await waitFor(`(${JS_ROWS}).includes(${JSON.stringify(marker)})`, 8000);
    await sleep(300);
    const t = await rowsText();
    check(`Shell [${shell}] 可输入并执行命令`, ok && (t.match(new RegExp(marker, "g")) || []).length >= 2, JSON.stringify(t.trim().slice(-50)));
    await cdp.eval(
      `(() => { const tabs = Array.from(document.querySelectorAll('#tabs-bar .tab')); const active = tabs.find(x => x.classList.contains('active')) || tabs[tabs.length - 1]; active?.querySelector('[data-tab-action="close"]')?.click(); return true; })()`,
    );
    await waitFor(`document.querySelectorAll('#tabs-bar .tab').length === ${before}`, 5000);
  }
  await setShellViaSettings("auto");

  // ===== 2. 工作空间右键菜单「添加 worktree」：分支冲突报错 → 换名后从远程主分支创建 =====
  await cdp.eval(
    `(() => { const ws = document.querySelector('.workspace.selected'); ws.querySelector('.workspace-row').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 })); return true; })()`,
  );
  await sleep(120);
  await cdp.eval(`document.querySelector('#context-menu [data-menu-action="add-worktree"]').click(), true`);
  check("工作空间右键菜单「添加 worktree」弹窗打开", await waitFor(`!!document.querySelector('#wt-branch-name')`, 5000));
  const modalTitle2 = await cdp.eval(`document.querySelector('.modal-title').textContent`);
  check("弹窗标题显示「需求A」", modalTitle2.includes("需求A"), modalTitle2);
  const dirVal = await cdp.eval(`document.querySelector('#wt-dir').value`);
  info("默认目录: " + dirVal);
  check("worktree 目录默认为 <工作空间目录>\\demo-repo", dirVal === join(wsDirA, "demo-repo"), dirVal);
  const branchDefault2 = await cdp.eval(`document.querySelector('#wt-branch-name').value`);
  check(
    "自定义规则（含 {repo}/{code}）生成默认分支名：feature/demo-repo-ws-a",
    branchDefault2 === "feature/demo-repo-ws-a",
    branchDefault2,
  );
  // 先填已存在的本地分支名 dev → 弹窗内显示 git 错误
  await cdp.eval(`document.querySelector('#wt-branch-name').focus(), true`);
  await cdp.send("Input.insertText", { text: "dev" });
  await sleep(100);
  await cdp.eval(`document.querySelector('#wt-create').click(), true`);
  const errShown = await waitFor(
    `(() => { const e = document.querySelector('#wt-error'); return !!e && !e.hidden && e.textContent.includes('dev'); })()`,
    15000,
  );
  const errText = await cdp.eval(`document.querySelector('#wt-error')?.textContent || ''`);
  info("分支冲突错误: " + JSON.stringify(errText.replace(/\s+/g, " ").slice(0, 110)));
  check(
    "分支名已存在时弹窗内显示 git 错误且不关闭弹窗",
    errShown && (await cdp.eval(`!!document.querySelector('#wt-branch-name')`)),
  );
  // 改成新分支名 feat-misc → 成功
  await cdp.eval(
    `(() => { const i = document.querySelector('#wt-branch-name'); i.value = 'feat-misc'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#wt-create').click(); return true; })()`,
  );
  const wtMisc = join(wsDirA, "demo-repo");
  const selectedMisc = await waitFor(
    `(() => { const m = Array.from(document.querySelectorAll('.workspace.selected .worktree-row')).find(r => r.querySelector('.wt-branch')?.textContent === 'feat-misc'); return !!m; })()`,
    30000,
  );
  check("从远程主分支创建 worktree 并加入工作空间「需求A」", selectedMisc && existsSync(wtMisc));

  // 清理：外部移除 worktree（模拟在别处删掉）→ 窗口重获焦点触发刷新 → 失效成员 → 移出工作空间
  const removed = await cdp.eval(
    `window.__TAURI_INTERNALS__.invoke('remove_worktree', { repoPath: ${JSON.stringify(repoPath)}, worktreePath: ${JSON.stringify(wtMisc)}, force: false }).then(() => 'ok').catch(e => 'err:' + e)`,
  );
  check("外部移除 feat-misc worktree", removed === "ok", removed);
  check("worktree 目录已删除、工作空间目录保留", !existsSync(wtMisc) && existsSync(wsDirA));
  await cdp.eval(`window.dispatchEvent(new Event('focus')), true`);
  const staleShown = await waitFor(`!!document.querySelector('.worktree-row.stale')`, 6000);
  check("刷新后工作空间内显示失效成员行", staleShown);
  const staleText = await cdp.eval(
    `document.querySelector('.worktree-row.stale')?.innerText.replace(/\\s+/g, ' ').trim() || ''`,
  );
  check("失效行提示「worktree 已不存在」", staleText.includes("已不存在"), JSON.stringify(staleText));
  // 失效行右键菜单：只有「从工作空间移除」（无删除 worktree）
  await cdp.eval(
    `document.querySelector('.worktree-row.stale').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 })), true`,
  );
  await sleep(150);
  const staleMenu = await cdp.eval(
    `(() => { const m = document.querySelector('#worktree-menu'); return { visible: !m.classList.contains('hidden'), items: Array.from(m.querySelectorAll('.menu-item:not(.hidden)')).map(i => i.textContent.trim()) }; })()`,
  );
  info("失效行右键菜单: " + JSON.stringify(staleMenu));
  check(
    "右键失效 worktree：仅提供「从工作空间移除」",
    staleMenu.visible && staleMenu.items.length === 1 && staleMenu.items[0].includes("从工作空间移除"),
    JSON.stringify(staleMenu),
  );
  await cdp.eval(`document.querySelector('#worktree-menu [data-wt-action="ungroup-worktree"]').click(), true`);
  const ungrouped = await waitFor(
    `!document.querySelector('.worktree-row.stale') && document.querySelectorAll('.worktree-row').length === 0`,
    6000,
  );
  check("失效成员移出后工作空间恢复为空", ungrouped);
  const wsAEmpty = await cdp.eval(
    `(() => { const ws = document.querySelector('.workspace.selected'); return !!ws.querySelector('.ws-empty') && ws.querySelector('.ws-count')?.textContent === '0'; })()`,
  );
  check("工作空间数量恢复为 0 并显示占位", wsAEmpty);
  const fsCount = await cdp.eval(
    `window.__TAURI_INTERNALS__.invoke('list_worktrees', { repoPath: ${JSON.stringify(repoPath)} }).then(l => l.length).catch(e => 'err:' + e)`,
  );
  check("git worktree 列表只剩主工作区", fsCount === 1, `count=${fsCount}`);

  summary();
  cdp.ws.close();
};

run(main);
