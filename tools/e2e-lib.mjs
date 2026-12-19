// 端到端测试公共库：WebView2 远程调试(CDP)连接、断言输出、常用输入模拟与原生对话框自动点击
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const here = dirname(fileURLToPath(import.meta.url));
const psScript = resolve(here, "click-native-dialog.ps1");

export const JS_ANY_PROMPT = `(() => { const p = document.querySelector('.term-pane:not(.hidden) .xterm-rows'); return !!p && p.innerText.trim().length > 0; })()`;
export const JS_ROWS = `(() => { const p = document.querySelector('.term-pane:not(.hidden) .xterm-rows'); return p ? p.innerText : ''; })()`;

export async function findTarget() {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch("http://127.0.0.1:9222/json");
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && t.url.startsWith("http://localhost:1420"));
      if (page) return page;
    } catch {
      /* retry */
    }
    await sleep(500);
  }
  throw new Error("找不到 WebView2 调试目标");
}

export class CDP {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = () => rej(new Error("ws connect failed"));
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject: rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      const desc = r.exceptionDetails.exception?.description || r.exceptionDetails.text || "unknown";
      throw new Error("页面内异常: " + desc);
    }
    return r.result?.value;
  }
}

/** 连接页面并启用 Runtime/Page 域 */
export async function connectCdp() {
  const target = await findTarget();
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  return cdp;
}

// ---------- 断言输出 ----------

const results = [];

export function check(name, ok, extra = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`);
}

export function info(msg) {
  console.log("      " + msg);
}

/** 打印汇总并设置退出码 */
export function summary() {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n===== ${results.length - failed.length}/${results.length} 通过 =====`);
  if (failed.length > 0) {
    console.log("失败用例: " + failed.map((f) => f.name).join("; "));
    process.exitCode = 1;
  }
}

// ---------- 原生对话框 / 页面交互辅助 ----------

/** 自动点击 worktree-deck 进程弹出的原生确认框（yes / no） */
export function clickDialog(choice) {
  return new Promise((res, rej) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psScript, "-Choice", choice],
      { timeout: 25000 },
      (err, stdout) => {
        if (err) rej(new Error("dialog helper failed: " + String(stdout) + " " + err.message));
        else res(String(stdout).trim());
      },
    );
  });
}

/** 绑定 cdp 的常用交互 helper */
export function createHelpers(cdp, defaultTimeout = 15000) {
  async function waitFor(expr, timeout = defaultTimeout, interval = 200) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (await cdp.eval(expr)) return true;
      } catch {
        /* 页面可能正在重载 */
      }
      await sleep(interval);
    }
    return false;
  }
  const rowsText = () => cdp.eval(JS_ROWS);
  async function focusTerminal() {
    await cdp.eval(
      `(() => { const ta = document.querySelector('.term-pane:not(.hidden) .xterm-helper-textarea'); if (ta) ta.focus(); return !!ta; })()`,
    );
  }
  async function typeText(text) {
    for (const ch of text) {
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch });
      await sleep(15);
    }
  }
  async function pressEnter() {
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
      text: "\r",
    });
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    });
  }
  async function screenshot(file) {
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(resolve(here, file), Buffer.from(shot.data, "base64"));
  }
  const tabCount = () => cdp.eval(`document.querySelectorAll('#tabs-bar .tab').length`);
  return { waitFor, rowsText, focusTerminal, typeText, pressEnter, screenshot, tabCount };
}

/** 运行测试主函数：异常时直接退出，避免挂起的 WebSocket 让进程卡住 */
export function run(main) {
  main().catch((e) => {
    console.error("测试脚本异常:", e);
    process.exit(2);
  });
}
