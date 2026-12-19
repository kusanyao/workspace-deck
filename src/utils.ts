/** 通用工具：DOM 查询、HTML 转义、路径处理、轻提示 */

/** 按 id 取元素（id 来自静态 index.html，确定存在） */
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** HTML 转义（拼接模板字符串时使用） */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

export function baseName(p: string): string {
  const s = p.replace(/[\\/]+$/, "");
  const idx = Math.max(s.lastIndexOf("\\"), s.lastIndexOf("/"));
  return idx >= 0 ? s.slice(idx + 1) : s;
}

export function joinPath(a: string, b: string): string {
  if (!a) return b;
  if (a.endsWith("\\") || a.endsWith("/")) return a + b;
  return a + "\\" + b;
}

/** 把名称/分支转为安全的目录名 */
export function safeName(s: string): string {
  return s
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** 路径比较键（统一分隔符与大小写，Windows 友好） */
export function pathKey(p: string): string {
  return p.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

export function pathEq(a: string, b: string): boolean {
  return pathKey(a) === pathKey(b);
}

export function toast(msg: string) {
  const root = $<HTMLDivElement>("toast-root");
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  root.appendChild(t);
  window.setTimeout(() => {
    t.classList.add("out");
    window.setTimeout(() => t.remove(), 260);
  }, 2600);
}
