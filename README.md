<div align="center">

# Workspace Deck

**按需求组织「工作空间」的多项目 Git worktree 管理器 + 内置终端**

面向 Claude Code 多需求并行开发的 Windows 桌面应用 · Tauri 2 + Rust + TypeScript

[![License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Tauri](https://img.shields.io/badge/Tauri-2.x-24C8D8?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-stable-orange?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D4?logo=windows&logoColor=white)](#系统要求)
[![Latest Release](https://img.shields.io/github/v/release/kusanyao/workspace-deck?color=brightgreen)](https://github.com/kusanyao/workspace-deck/releases/latest)

<img src="docs/screenshots/main.png" alt="Workspace Deck 主界面" width="860" />

</div>

## 关于

用 Claude Code 同时推进多个需求时，最麻烦的往往是在同一份工作区里来回切分支——切错分支、改错代码、终端会话被 Ctrl+C 打断。

**Workspace Deck** 把「一个需求」抽象成一个**工作空间**：

- 每个工作空间对应磁盘上的一个真实目录（`<上级目录>\<编号>`），其中可以同时放入**多个项目**的 worktree；
- 选中工作空间，右侧立即打开以该目录为工作目录的终端——一次 Claude Code 会话即可跨项目工作；
- 每个工作空间的终端相互独立、切换不中断；新需求开新工作空间，不再手动 `git checkout`。

### 核心概念

| 概念 | 说明 |
| --- | --- |
| 工作空间 | 一个需求 = 一个目录 + 一组关联的 worktree；点击即打开它的终端 |
| 项目（仓库） | 添加 worktree 时选择并记住的 Git 仓库，无需单独维护项目列表 |
| Worktree | 基于远程默认分支拉取的独立工作副本，默认建在 `<工作空间目录>\<仓库名>` |
| 终端 | 每个工作空间独立的多标签终端（真实 PTY），切换工作空间时保持运行 |

## 截图

<table>
  <tr>
    <td align="center"><b>添加 worktree</b><br/><img src="docs/screenshots/add-worktree.png" width="420" alt="添加 worktree" /></td>
    <td align="center"><b>工作空间右键菜单</b><br/><img src="docs/screenshots/context-menu.png" width="420" alt="工作空间右键菜单" /></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><b>设置</b><br/><img src="docs/screenshots/settings.png" width="560" alt="设置页" /></td>
  </tr>
</table>

## 功能特性

### 工作空间与 worktree

- **新建工作空间**：填写中文需求名，自动生成随机 6 位目录编号（可手动修改或点「随机」），创建时在上级目录下建立子目录并打开终端
- **打开已有工作空间**：选择磁盘上已有的工作空间目录，自动扫描其下的 git worktree 子目录并恢复为成员；已在列表中的目录直接选中，不重复添加
- **添加 worktree**：选择 Git 仓库 → 自动 `git fetch origin` → 基于远程默认分支（`origin/HEAD`，回退 `origin/main`、`origin/master`）新建分支并创建 worktree；使用 `--no-track`，新分支上游不会误指向基准分支
- **分支名规则**：新增 worktree 时按设置中的规则生成默认分支名（默认 `feature-{code}`），可手动修改，切换仓库自动重新生成
- **worktree 管理**：移出工作空间（不删目录）、删除 worktree（只删工作目录不删分支；有未提交改动时二次确认强制删除）；外部删除的 worktree 会显示为「失效」并允许移出
- **删除工作空间**：关闭其终端，不删除磁盘目录与 worktree

### 内置终端

- 基于 xterm.js + ConPTY 的真实终端，Claude Code 等全屏 TUI 正常渲染
- 每个工作空间独立的多标签终端，**切换工作空间时会话保持运行**
- 标签页可关闭、重启；终端进程退出后给出提示
- 终端 Shell 可选：自动（Windows PowerShell / PowerShell 7）、pwsh、Git Bash、cmd
- 常用剪贴板快捷键：`Ctrl+C`（有选区时）复制、`Ctrl+V` 粘贴、`Ctrl+Shift+C/V`

### 界面与体验

- **右键菜单**：
  - 工作空间 → 打开目录 / 添加 worktree… / 重命名… / 删除工作空间…
  - worktree 成员 → 在 VS Code 中打开 / 在 IntelliJ IDEA 中打开 / 移出工作空间 / 删除 worktree…（失效成员仅「从工作空间移除」）
- **设置页**：工作空间上级目录、分支名规则、终端 Shell
- 侧边栏宽度可拖拽；窗口重新获得焦点自动刷新 worktree 列表；配置自动持久化
- 中文 NSIS 安装向导：按当前用户安装（无需管理员权限）、桌面/开始菜单快捷方式、控制面板可卸载

## 下载安装

从 [Releases](https://github.com/kusanyao/workspace-deck/releases/latest) 下载最新版安装包：

```text
WorkspaceDeck_<版本>_x64-setup.exe
```

- 双击运行，按中文向导安装到当前用户目录（默认 `%LOCALAPPDATA%\Programs\WorkspaceDeck`），无需管理员权限
- 安装包**未进行代码签名**，如 Windows SmartScreen 弹出提示，请点击「更多信息 → 仍要运行」
- 安装时会检测 WebView2 Runtime，缺失时给出下载提示

### 系统要求

| 项目 | 要求 |
| --- | --- |
| 系统 | Windows 10 / 11 x64 |
| Git | 必需（核心功能基于 git worktree，需将 `git` 加入 PATH） |
| WebView2 Runtime | Win10/11 一般已自带，没有时安装向导会提示 |
| Claude Code（可选） | 在终端里直接输入 `claude` 使用，需自行安装并登录 |

## 快速上手

1. **配置设置**（右上角 ⚙）：设置「工作空间上级目录」（如 `D:\workspaces`）与「分支名规则」（默认 `feature-{code}`）
2. **新建工作空间**：右上角「＋ 工作空间 ▾」→「新建工作空间…」，填写需求名，确认或修改随机目录编号
3. **添加 worktree**：右键工作空间 →「添加 worktree…」→ 选择 Git 仓库、确认分支名与目录 →「拉取并创建 worktree」
4. **打开终端**：点击工作空间行，右侧即打开以工作空间目录为 cwd 的终端，输入 `claude` 开始工作
5. **更多终端**：点击标签栏 `＋` 新建标签；右键 worktree 成员可移出或删除

### 分支名规则

| 占位符 | 含义 |
| --- | --- |
| `{code}` | 工作空间目录编号（如 `483921`、`ws-a`） |
| `{repo}` | 仓库名（如 `web-app`） |
| `{name}` | 工作空间名称 |

- 默认规则：`feature-{code}`；支持用 `/` 分层，如 `feature/{repo}-{code}`
- 生成结果会自动清理为合法的 git 分支名；留空则每次手动填写
- 手动改过分支名后，切换仓库不会覆盖；未手动修改则按新仓库重新生成

## 从源码运行

**前置条件**：Node.js 20+、Rust（MSVC 工具链）、Git、WebView2 Runtime。

```bash
git clone https://github.com/kusanyao/workspace-deck.git
cd workspace-deck
npm install
npm run tauri dev
```

## 构建发布版

```bash
# 方式一：Tauri 官方打包（需联网下载 WiX / NSIS）
npm run tauri build

# 方式二：离线打包（使用本机缓存的 NSIS，无需联网）
npm run tauri build -- --no-bundle   # 产出 src-tauri/target/release/workspace-deck.exe
npm run installer                     # 用 tools/build-installer.mjs 编译 NSIS 安装包
```

| 产物 | 路径 |
| --- | --- |
| 可执行文件 | `src-tauri/target/release/workspace-deck.exe`（约 10 MB，单文件可运行） |
| 安装包 | `src-tauri/target/release/bundle/nsis/WorkspaceDeck_<版本>_x64-setup.exe`（同时复制到 `release/`） |

## 项目结构

```text
src/                        前端（TypeScript，分层单向依赖）
  main.ts                   入口：DOM 事件绑定与启动初始化
  state.ts                  全局 store、state.json 读写、查找辅助
  views.ts                  纯渲染：侧边栏 / 标题栏 / 终端标签栏
  ops.ts                    业务操作层（唯一修改 store 并负责渲染 + 持久化的入口）
  modal.ts / modals/        通用弹窗框架与各弹窗（工作空间 / 添加 worktree / 打开已有 / 设置）
  menus.ts                  右键菜单与右上角下拉菜单
  terminal.ts               TerminalManager（xterm.js 视图、剪贴板、PTY IPC、多标签）
  api.ts / types.ts / utils.ts
src-tauri/src/              后端（Rust）
  git.rs                    git 命令封装（worktree 列表/创建/删除、远程分支、目录扫描）
  pty.rs                    portable-pty（ConPTY）会话管理，输出合并后推送前端
  shells.rs                 Shell 探测与解析
  lib.rs                    命令注册与 state.json 读写
src-tauri/installer/        中文 NSIS 安装脚本
tools/                      端到端测试（CDP 驱动）、打包与辅助脚本
docs/screenshots/           README 截图
```

## 测试

项目自带基于 WebView2 远程调试（CDP）的端到端测试，不占用真实鼠标键盘：

```bash
# 1. 准备测试仓库（两个仓库 + 裸远程 origin）与初始状态
node tools/setup-test-repo.mjs

# 2. 带调试端口启动应用
WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 npm run tauri dev

# 3. 依次运行四套测试
node tools/e2e-test.mjs            # 主流程：设置/工作空间/添加 worktree/终端/删除/持久化（53 项）
node tools/e2e-remove.mjs          # 真实 UI 删除流程，自动点击原生确认框（14 项）
node tools/e2e-misc.mjs            # 设置页切换 Shell/分支名规则、分支冲突、失效成员（22 项）
node tools/e2e-open-workspace.mjs  # 打开已有工作空间：扫描恢复、去重、空目录（17 项）
```

公共的 CDP 连接、断言输出、输入模拟与原生确认框点击封装在 `tools/e2e-lib.mjs`。

## 常见问题

**Q：安装或首次运行被 SmartScreen 拦截？**
安装包未做代码签名，点击「更多信息 → 仍要运行」即可。

**Q：添加 worktree 提示拉取失败 / 找不到远程主分支？**
需要仓库已配置名为 `origin` 的远程且网络可达；程序会依次尝试远程默认分支、`origin/main`、`origin/master`。

**Q：为什么新分支基于远程默认分支，但 `git status` 不显示它跟踪任何远程分支？**
创建时使用了 `--no-track`，避免上游误指向基准分支（否则 `git pull` 会拉到主分支）。首次推送执行 `git push -u origin <分支名>` 建立同名上游即可。

**Q：右键「在 VS Code / IDEA 中打开」找不到编辑器？**
程序会自动探测 PATH、标准安装目录、JetBrains Toolbox 与开始菜单快捷方式；找不到时请安装对应编辑器，或把它的可执行文件所在目录加入 PATH。

**Q：能在里面直接跑 Claude Code 吗？**
可以。点击工作空间打开右侧终端后输入 `claude`，全屏 TUI 正常显示；每个工作空间的多个终端标签互不影响。

**Q：从旧名称 Worktree Deck 升级会丢配置吗？**
不会。配置目录改为 `com.shaoqing.workspace-deck`，并兼容读取旧目录 `com.shaoqing.worktree-deck` 下的 `state.json`。

## 参与贡献

欢迎提 Issue 和 Pull Request。

- Bug 反馈 / 功能建议请先搜索已有 Issue，并附上系统版本、复现步骤
- 提交代码前请运行 `npm run build`、`cargo check` 与上述端到端测试
- 代码风格：前端按分层放置（`state` / `views` / `ops` / `modals` / `menus`），后端命令集中在 `src-tauri/src/`

## 致谢

- [Tauri](https://tauri.app) — 跨平台桌面应用框架
- [xterm.js](https://xtermjs.org) — 终端前端组件
- [portable-pty](https://github.com/wez/wezterm/tree/main/pty) — 跨平台 PTY
- [Claude Code](https://www.anthropic.com/claude-code) — 本工具面向的核心工作流

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
