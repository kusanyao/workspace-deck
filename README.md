# Workspace Deck

一个面向 Claude Code 多需求并行开发的 **Git worktree 管理器 + 内置终端**（Tauri 2 + Rust + xterm.js）。

**工作空间按需求组织**：一个工作空间 = 一个需求，对应磁盘上的一个真实目录（`<工作空间上级目录>\<随机编号>`，编号可手动修改）。在工作空间上右键 →「添加 worktree…」选择 Git 仓库、从远程主分支拉取创建 worktree（可加入多个项目）；选中工作空间，右侧即打开它的终端（工作目录 = 工作空间目录，一次 Claude Code 会话即可跨项目工作）。

## 截图

![主界面：左侧工作空间列表，右侧工作空间终端](docs/screenshots/main.png)

| 添加 worktree | 工作空间右键菜单 |
| --- | --- |
| ![添加 worktree](docs/screenshots/add-worktree.png) | ![右键菜单](docs/screenshots/context-menu.png) |

![设置页](docs/screenshots/settings.png)

## 功能

- **设置页面（右上角 ⚙）**
  - 配置「工作空间上级目录」：新建工作空间时默认在该目录下新建以随机编号命名的子目录
  - 配置「分支名规则」：新增 worktree 时用它生成默认分支名（默认 `feature-{code}`）；占位符 `{code}`=工作空间目录编号、`{repo}`=仓库名、`{name}`=工作空间名称，支持 `/` 分层，留空则手动填写；自动清理为合法 git 分支名
- **工作空间（按需求创建）**
  - 新建工作空间：名称可中文；自动生成随机 6 位目录编号，目录 = `<上级目录>\<编号>`，编号可手动修改或点「随机」重新生成；创建时自动在磁盘建立目录并选中打开终端
  - 点击工作空间行 → 右侧打开该工作空间的终端（cwd = 工作空间目录）；左侧 ▾ 折叠/展开 worktree 列表
  - **右上角「＋ 工作空间 ▾」菜单**：把「新建工作空间…」与「打开已有工作空间…」合在一个下拉菜单里（空状态时两个按钮并排显示）
  - **右键工作空间弹出菜单**：打开目录（资源管理器）/ 添加 worktree… / 重命名…（已有工作空间的目录/编号只读、不可修改）/ 删除工作空间…（关闭其终端，不删除目录和 worktree）；工作空间行不再放内联操作按钮
  - 侧边栏只显示工作空间列表（不再有项目区 / 未分组区块）
  - **打开已有工作空间**：右上角「＋ 工作空间 ▾」→「打开已有工作空间…」→ 选择/填写磁盘上已有的工作空间目录（点「浏览…」默认定位到设置里的「工作空间上级目录」）→ 自动扫描其下各 git worktree 子目录（恢复为成员并把对应主仓库加回内部仓库列表；非 git 子目录忽略）→ 名称默认取目录名、可改为中文 → 打开后自动选中并进入终端；目录已在列表中时直接选中不重复添加；没有 worktree 的目录也可作为空工作空间打开
  - 一个工作空间可包含**多个项目**的 worktree，成员行显示「项目名 + 分支」
- **添加 worktree（工作空间右键菜单 →「添加 worktree…」）**
  - 弹窗中选择 Git 仓库目录（下拉列出用过的仓库，或点「浏览…」选择新的 Git 仓库目录并自动记住）
  - 新分支名默认按「设置 → 分支名规则」生成（可手动修改，切换仓库会按规则重新生成）；执行 **`git fetch origin` 拉取远程最新**，再**基于远程主分支**（优先远程默认分支 `origin/HEAD`，其次 `origin/main`、`origin/master`）新建分支并在 worktree 目录创建 worktree；用 `--no-track` 创建，新分支上游不指向基准远程分支（首次 `git push -u origin <分支>` 时再建立同名上游）
  - worktree 目录默认 `<工作空间目录>\<仓库名>`（同一工作空间重复添加同一仓库时追加 `-<分支名>`），可手动修改
- **worktree 管理**
  - **右键 worktree 成员行弹出菜单**：移出工作空间（仅从工作空间移除，不删目录）/ 删除 worktree…（只删工作目录不删分支；有未提交改动时二次确认强制删除）；成员行不再放内联操作按钮，失效成员行右键仅提供「从工作空间移除」
  - 外部删除的 worktree 刷新后显示「失效」行，可一键移出
- **右侧终端**
  - 终端会话按工作空间管理：**每个工作空间有独立、持久的多标签终端**，切换工作空间时保持运行，Claude Code 会话不中断
  - 每个工作空间支持多个终端标签页（中键或 ✕ 关闭；进程退出后可点 ↻ 重启）
  - 终端内 `Ctrl+C`（有选区时）复制、`Ctrl+V` 粘贴、`Ctrl+Shift+C/V` 同样可用
- **其他**
  - 终端 Shell 在「设置」（右上角 ⚙）中选择：自动 / PowerShell 7 (pwsh) / Windows PowerShell / Git Bash / cmd（对新建终端生效）
  - 侧边栏宽度可拖拽调整；工作空间（含目录）、上级目录、记住的仓库、选中工作空间、Shell 偏好自动持久化
  - 窗口重新获得焦点时自动刷新 worktree 列表

## 开发

要求：Node 20+、Rust（MSVC 工具链）、WebView2 Runtime（Win10/11 一般已自带）。

```bash
npm install
npm run tauri dev
```

## 构建发布版

```bash
npm run tauri build
```

产物位于 `src-tauri/target/release/`：可执行文件 `workspace-deck.exe`（单文件即可运行，约 10 MB），以及 `bundle/` 下的 msi / nsis 安装包。

> 打包安装包时 Tauri 会从 GitHub 下载 WiX / NSIS 工具链，若网络不通会报 `timeout: global`；
> 此时可运行 `npm run tauri build -- --no-bundle`，直接使用 `target/release/workspace-deck.exe`。

### 离线打包安装程序（推荐）

本机缓存了 NSIS 工具链（`%LOCALAPPDATA%\tauri\NSIS\Bin\makensis.exe`）时，可完全离线编译中文安装包：

```bash
npm run tauri build -- --no-bundle   # 先产出 target/release/workspace-deck.exe
npm run installer                     # 用 tools/build-installer.mjs 编译 NSIS 安装包
```

- 脚本：`src-tauri/installer/installer.nsi`
- 产物：`src-tauri/target/release/bundle/nsis/WorkspaceDeck_0.1.0_x64-setup.exe`（约 2.1 MB，同时复制到 `release/`）
- 特性：中文安装向导、按当前用户安装（无需管理员权限，默认装到 `%LOCALAPPDATA%\Programs\WorkspaceDeck`）、桌面与开始菜单快捷方式、控制面板可卸载、缺少 WebView2 Runtime 时安装后弹窗提示

## 端到端测试

`tools/` 下提供通过 WebView2 远程调试（CDP）驱动的自动化测试，不占用真实鼠标键盘：

```bash
# 1. 准备测试环境：两个仓库（demo-repo / demo-repo2，各含 main、dev）及其裸远程 origin
#    （远程 main 上有一个本地仓库尚未 fetch 的提交，用于验证确实先 fetch）+ 初始状态
node tools/setup-test-repo.mjs

# 2. 带调试端口启动应用
WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 npm run tauri dev

# 3. 依次运行三组测试
node tools/e2e-test.mjs     # 设置页、建工作空间(中文名+随机编号目录)、工作空间 ＋ 选仓库从远程主分支拉取 worktree、
                            # 右键菜单（添加 worktree / 重命名 / 删除）、切换仓库、终端 cwd 与会话保活、编辑仅改名、
                            # 真实 UI 删除、持久化（53 项）
node tools/e2e-remove.mjs   # 真实 UI 删除流程：自动点击原生确认框（普通移除 + 脏 worktree 强制移除）（14 项）
node tools/e2e-misc.mjs     # 设置页切换 Shell 与自定义分支名规则、分支冲突报错、外部删除后的失效成员移出（右键菜单）（22 项）
node tools/e2e-open-workspace.mjs # 打开已有工作空间：扫描恢复成员、改名打开、重复打开去重、空目录、无效目录（17 项）
```

另可用 `node tools/cdp-eval.mjs "<js 表达式>"` 在运行中的应用页面里执行任意 JS 做调试。4 个脚本共用的 CDP 连接、断言输出、输入模拟与原生确认框自动点击封装在 `tools/e2e-lib.mjs`。

## 技术结构

**后端（Rust）**

| 部分 | 说明 |
| --- | --- |
| `src-tauri/src/git.rs` | git 命令封装：解析仓库、`worktree list --porcelain`、创建/移除 worktree（含目录占用探测与空容器清理）、`create_worktree_from_remote`（fetch + 远程主分支建 worktree）、`scan_workspace_dir`（扫描已有工作空间目录识别 worktree）、`ensure_dir` 创建工作空间目录 |
| `src-tauri/src/pty.rs` | portable-pty（ConPTY）会话管理，输出经 base64 事件合并后推给前端，Windows 下用 `taskkill /T` 清理进程树 |
| `src-tauri/src/shells.rs` | Shell 探测与解析（pwsh / powershell / Git Bash / cmd） |
| `src-tauri/src/lib.rs` | 命令注册、`state.json` 读写（含旧配置目录兼容回退） |
| `src-tauri/installer/installer.nsi` | 中文 NSIS 安装包脚本 |

**前端（TypeScript，按职责分层，依赖方向单向）**

| 部分 | 说明 |
| --- | --- |
| `src/main.ts` | 入口：DOM 事件绑定与启动初始化（~160 行） |
| `src/state.ts` | 全局 `store`、`state.json` 读写（带 `version`）、find/resolve 辅助 |
| `src/views.ts` | 纯渲染：侧边栏（工作空间列表）、主区标题栏、终端标签栏 |
| `src/ops.ts` | 业务操作层（唯一对 store 做结构性修改并负责渲染+持久化的入口）：`refreshProject`（请求序号防乱序）、选中/删除工作空间、移除 worktree 等 |
| `src/modal.ts` | 通用弹窗框架：统一处理遮罩点击 / Esc / Enter 提交 / 错误区 / busy 状态 / 关闭清理 |
| `src/modals/workspace-modal.ts` | 新建工作空间（名称+随机编号）与编辑（仅改名）弹窗 |
| `src/modals/add-worktree-modal.ts` | 添加 worktree 弹窗（选仓库 → fetch → 基于远程主分支创建） |
| `src/modals/open-workspace-modal.ts` | 打开已有工作空间弹窗（含扫描面板） |
| `src/modals/settings-page.ts` | 设置页（工作空间上级目录、终端 Shell） |
| `src/menus.ts` | 工作空间/worktree 右键菜单与右上角下拉菜单 |
| `src/terminal.ts` | `TerminalManager`（单例导出）：xterm 视图、剪贴板快捷键、PTY IPC、多标签与会话管理 |
| `src/types.ts` / `src/utils.ts` / `src/api.ts` | 领域类型 / 工具（esc、路径、toast）/ Tauri 命令封装 |
