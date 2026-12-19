// 用本机缓存/已安装的 NSIS makensis 编译中文安装包（离线，不依赖 GitHub 下载）
// 用法: node tools/build-installer.mjs
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const exePath = join(root, "src-tauri", "target", "release", "workspace-deck.exe");
const nsiPath = join(root, "src-tauri", "installer", "installer.nsi");
const outDir = join(root, "src-tauri", "target", "release", "bundle", "nsis");

if (!existsSync(exePath)) {
  console.error("未找到 release 可执行文件，请先运行: npm run tauri build -- --no-bundle");
  process.exit(1);
}

const candidates = [
  process.env.NSIS_MAKENSIS,
  join(process.env.LOCALAPPDATA || "", "tauri", "NSIS", "Bin", "makensis.exe"),
  join(process.env.ProgramFiles || "", "NSIS", "makensis.exe"),
  join(process.env["ProgramFiles(x86)"] || "", "NSIS", "makensis.exe"),
  "makensis",
].filter(Boolean);
const makensis = candidates.find((c) => c === "makensis" || existsSync(c));
if (!makensis) {
  console.error(
    "未找到 makensis.exe。可设置环境变量 NSIS_MAKENSIS 指向 makensis.exe，或安装 NSIS。\n检查过: " +
      candidates.join("; "),
  );
  process.exit(1);
}

// makensis 需要 UTF-8 BOM 才能正确解析中文（NSIS 3）
const raw = readFileSync(nsiPath, "utf8");
if (!raw.startsWith("﻿")) {
  writeFileSync(nsiPath, "﻿" + raw, "utf8");
}

mkdirSync(outDir, { recursive: true });
console.log("makensis:", makensis);
const res = spawnSync(makensis, [nsiPath], { cwd: here, stdio: "inherit" });
if (res.status !== 0) {
  console.error("安装包编译失败");
  process.exit(res.status ?? 1);
}
console.log("安装包已生成:", outDir);
