import { Terminal, type ITheme } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { listen } from "@tauri-apps/api/event";
import "@xterm/xterm/css/xterm.css";
import { api } from "./api";
import { $ } from "./utils";

export interface TerminalSession {
  id: string;
  /** 所属工作空间 id */
  ownerKey: string;
  /** 终端工作目录（工作空间目录） */
  cwd: string;
  title: string;
  exited: boolean;
  disposed: boolean;
  paneEl: HTMLDivElement;
  term: Terminal;
  fit: FitAddon;
}

const TERMINAL_THEME: ITheme = {
  background: "#12141a",
  foreground: "#d6d9df",
  cursor: "#d6d9df",
  cursorAccent: "#12141a",
  selectionBackground: "rgba(88, 166, 255, 0.35)",
  black: "#1e2129",
  red: "#f47067",
  green: "#7ee787",
  yellow: "#e3b341",
  blue: "#6cb6ff",
  magenta: "#d2a8ff",
  cyan: "#76e3ea",
  white: "#d6d9df",
  brightBlack: "#6e7681",
  brightRed: "#ff938a",
  brightGreen: "#aff5b4",
  brightYellow: "#f2cc60",
  brightBlue: "#91d2ff",
  brightMagenta: "#e2c5ff",
  brightCyan: "#a5f3f7",
  brightWhite: "#ffffff",
};

const encoder = new TextEncoder();

function b64encode(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function b64decode(data: string): Uint8Array {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** 剪贴板快捷键：Ctrl+C 有选区时复制；Ctrl+V 粘贴；Ctrl+Shift+C / Ctrl+Shift+V 同样支持 */
function attachClipboardShortcuts(term: Terminal) {
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== "keydown") return true;
    if (!e.ctrlKey || e.altKey) return true;
    const key = e.key.toLowerCase();
    if (key === "c" && (term.hasSelection() || e.shiftKey)) {
      if (term.hasSelection()) {
        navigator.clipboard.writeText(term.getSelection()).catch(() => {});
        term.clearSelection();
      }
      return false;
    }
    if (key === "v") {
      navigator.clipboard
        .readText()
        .then((text) => {
          if (text) term.paste(text);
        })
        .catch(() => {});
      return false;
    }
    return true;
  });
}

/** 管理各工作空间的终端会话；每个工作空间的会话在切换时保持运行 */
export class TerminalManager {
  private root: HTMLElement;
  private onChange: () => void = () => {};
  private sessions = new Map<string, TerminalSession>();
  private activeByOwner = new Map<string, string>();
  private currentOwner: string | null = null;
  private shell = "auto";
  private counter = 1;
  private ready: Promise<void>;

  constructor(root: HTMLElement) {
    this.root = root;
    this.ready = this.initEvents();
  }

  setOnChange(fn: () => void) {
    this.onChange = fn;
  }

  setShell(shell: string) {
    this.shell = shell;
  }

  private async initEvents() {
    await listen<{ id: string; data: string }>("pty://output", (e) => {
      const s = this.sessions.get(e.payload.id);
      if (s && !s.disposed) {
        s.term.write(b64decode(e.payload.data));
      }
    });
    await listen<{ id: string }>("pty://exit", (e) => {
      const s = this.sessions.get(e.payload.id);
      if (!s || s.disposed || s.exited) return;
      s.exited = true;
      s.term.write("\r\n\x1b[90m[进程已退出 — 点击标签上的 ↻ 重新启动]\x1b[0m\r\n");
      this.onChange();
    });
  }

  tabsFor(ownerKey: string): TerminalSession[] {
    return Array.from(this.sessions.values()).filter((s) => s.ownerKey === ownerKey);
  }

  activeTabId(ownerKey: string): string | null {
    return this.activeByOwner.get(ownerKey) ?? null;
  }

  private createTerminalView(paneEl: HTMLDivElement): { term: Terminal; fit: FitAddon } {
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 14,
      fontFamily: "'Cascadia Mono', Consolas, 'Courier New', monospace",
      scrollback: 10000,
      theme: TERMINAL_THEME,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(paneEl);
    attachClipboardShortcuts(term);
    return { term, fit };
  }

  async createTab(ownerKey: string, cwd: string): Promise<TerminalSession> {
    await this.ready;
    const id = crypto.randomUUID();
    const paneEl = document.createElement("div");
    paneEl.className = "term-pane hidden";
    paneEl.dataset.tab = id;
    this.root.appendChild(paneEl);

    const { term, fit } = this.createTerminalView(paneEl);
    const title = `终端 ${this.counter++}`;
    const session: TerminalSession = {
      id,
      ownerKey,
      cwd,
      title,
      exited: false,
      disposed: false,
      paneEl,
      term,
      fit,
    };
    this.sessions.set(id, session);
    this.activeByOwner.set(ownerKey, id);
    if (this.currentOwner === ownerKey) this.syncVisibility();
    this.wireSession(session);

    try {
      if (this.currentOwner === ownerKey) this.fitSession(session);
      await api.ptySpawn({
        id,
        cwd,
        cols: term.cols || 80,
        rows: term.rows || 24,
        shell: this.shell,
      });
    } catch (err) {
      session.exited = true;
      term.write(`\r\n\x1b[31m启动终端失败: ${String(err)}\x1b[0m\r\n`);
    }

    this.onChange();
    return session;
  }

  private wireSession(session: TerminalSession) {
    const { id, term } = session;
    term.onData((data) => {
      if (session.exited || session.disposed) return;
      api.ptyWrite(id, b64encode(encoder.encode(data))).catch(() => {});
    });
    term.onResize(({ cols, rows }) => {
      if (session.exited || session.disposed) return;
      api.ptyResize(id, cols, rows).catch(() => {});
    });
  }

  /** 选中某个工作空间：显示它的活动终端；没有终端则用 cwd 自动创建一个 */
  async selectOwner(ownerKey: string | null, cwd: string | null) {
    await this.ready;
    this.setActiveOwner(ownerKey);
    if (ownerKey && cwd && this.tabsFor(ownerKey).length === 0) {
      await this.createTab(ownerKey, cwd);
    }
    this.onChange();
  }

  setActiveOwner(ownerKey: string | null) {
    this.currentOwner = ownerKey;
    if (ownerKey) {
      const activeId = this.activeByOwner.get(ownerKey);
      let session = activeId ? this.sessions.get(activeId) : undefined;
      if (!session) {
        const list = this.tabsFor(ownerKey);
        session = list[list.length - 1];
        if (session) this.activeByOwner.set(ownerKey, session.id);
      }
    }
    this.syncVisibility();
  }

  activateTab(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.activeByOwner.set(s.ownerKey, id);
    if (this.currentOwner === s.ownerKey) this.syncVisibility();
    this.onChange();
  }

  async closeTab(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.disposeSession(s);
    api.ptyKill(id).catch(() => {});
    this.onChange();
  }

  async restartTab(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    const { ownerKey, cwd } = s;
    this.disposeSession(s);
    api.ptyKill(id).catch(() => {});
    await this.createTab(ownerKey, cwd);
  }

  /** 关闭某个工作空间的全部终端（删除工作空间时用） */
  async closeOwnerTabs(ownerKey: string) {
    const list = this.tabsFor(ownerKey);
    const kills: Promise<void>[] = [];
    for (const s of list) {
      this.disposeSession(s);
      kills.push(api.ptyKill(s.id).catch(() => {}));
    }
    await Promise.all(kills);
    this.onChange();
  }

  resizeActive() {
    const s = this.activeSession();
    if (s) this.fitSession(s);
  }

  /** 当前应显示的会话：完全由 (currentOwner, activeByOwner, sessions) 推导 */
  private activeSession(): TerminalSession | undefined {
    if (!this.currentOwner) return undefined;
    const id = this.activeByOwner.get(this.currentOwner);
    return id ? this.sessions.get(id) : undefined;
  }

  /** 可见性统一入口：只显示 activeSession，其余隐藏，并对其 fit + 聚焦 */
  private syncVisibility() {
    const active = this.activeSession();
    for (const s of this.sessions.values()) {
      s.paneEl.classList.toggle("hidden", s !== active);
    }
    if (!active) return;
    requestAnimationFrame(() => {
      if (active.disposed) return;
      this.fitSession(active);
      active.term.focus();
    });
  }

  private fitSession(s: TerminalSession) {
    if (s.disposed || s.paneEl.classList.contains("hidden")) return;
    try {
      s.fit.fit();
    } catch {
      /* 忽略尺寸计算异常 */
    }
  }

  private disposeSession(s: TerminalSession) {
    s.disposed = true;
    this.sessions.delete(s.id);
    try {
      s.term.dispose();
    } catch {
      /* ignore */
    }
    s.paneEl.remove();
    const owner = s.ownerKey;
    if (this.activeByOwner.get(owner) === s.id) {
      const remain = this.tabsFor(owner);
      const next = remain[remain.length - 1];
      if (next) this.activeByOwner.set(owner, next.id);
      else this.activeByOwner.delete(owner);
    }
    if (this.currentOwner === owner) this.syncVisibility();
  }
}

/** 应用唯一的终端管理器实例 */
export const terminalManager = new TerminalManager($<HTMLDivElement>("terminals-root"));
