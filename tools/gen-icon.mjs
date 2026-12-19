// 生成 512x512 应用图标 PNG：深蓝圆角方块 + 白色 git 分支图形
// 用法: node tools/gen-icon.mjs  ->  src-tauri/app-icon.png
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SIZE = 512;
const out = resolve(dirname(fileURLToPath(import.meta.url)), "../src-tauri/app-icon.png");

function clamp(v, lo = 0, hi = 1) {
  return Math.min(hi, Math.max(lo, v));
}
function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}
// 圆角矩形 SDF (负值在内)
function rrectSdf(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - (hw - r);
  const dy = Math.abs(y - cy) - (hh - r);
  const ax = Math.max(dx, 0);
  const ay = Math.max(dy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(dx, dy), 0) - r;
}
// 线段距离
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

// 分支图形几何（512 坐标系）
const stroke = 26;
const nodes = [
  [170, 124, 38], // 左上
  [170, 388, 38], // 左下
  [342, 124, 38], // 右上
];
const mainLine = [170, 124, 170, 388];
const branchLine1 = [170, 292, 342, 292];
const branchLine2 = [342, 292, 342, 124];

const pixels = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const px = x + 0.5;
    const py = y + 0.5;
    const i = (y * SIZE + x) * 4;

    // 背景圆角方块（带 蓝色渐变）
    const dBox = rrectSdf(px, py, 256, 256, 232, 232, 96);
    const bgA = 1 - smoothstep(-1.5, 1.5, dBox);
    const t = py / SIZE;
    let r = 37 + (23 - 37) * t;
    let g = 99 + (55 - 99) * t;
    let b = 235 + (143 - 235) * t;

    // 图形（白色）
    let d = Infinity;
    for (const [nx, ny, nr] of nodes) d = Math.min(d, Math.hypot(px - nx, py - ny) - nr);
    d = Math.min(d, segDist(px, py, ...mainLine) - stroke / 2);
    d = Math.min(d, segDist(px, py, ...branchLine1) - stroke / 2);
    d = Math.min(d, segDist(px, py, ...branchLine2) - stroke / 2);
    const fgA = 1 - smoothstep(-1.5, 1.5, d);
    // 只保留圆角方块内部
    const fg = fgA * bgA;

    r = r * (1 - fg) + 255 * fg;
    g = g * (1 - fg) + 255 * fg;
    b = b * (1 - fg) + 255 * fg;

    pixels[i] = Math.round(r);
    pixels[i + 1] = Math.round(g);
    pixels[i + 2] = Math.round(b);
    pixels[i + 3] = Math.round(bgA * 255);
  }
}

// 最小 PNG 编码（RGBA，无滤波）
function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const tab = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      tab[n] = c >>> 0;
    }
    return tab;
  })());
  let crc = 0xffffffff;
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0; // filter none
  pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log("icon written:", out, png.length, "bytes");
