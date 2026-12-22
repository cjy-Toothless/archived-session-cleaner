# 已归档会话清理（Archived Session Cleaner）

[简体中文](README.md) | [English](README.en.md)

[![最新版本](https://img.shields.io/github/v/release/cjy-Toothless/archived-session-cleaner?style=flat-square)](https://github.com/cjy-Toothless/archived-session-cleaner/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/cjy-Toothless/archived-session-cleaner/ci.yml?branch=main&style=flat-square)](https://github.com/cjy-Toothless/archived-session-cleaner/actions/workflows/ci.yml)
[![DSH 兼容版本](https://img.shields.io/badge/DSH-0.3.0--rc.4-4D6BFE?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness)
[![License: MIT](https://img.shields.io/github/license/cjy-Toothless/archived-session-cleaner?style=flat-square)](LICENSE)

![归档会话清理图标](icon.svg)

为 DeepSeek Harness（DSH）提供一个只针对**已归档会话**的逐条永久删除入口。归档只是把会话从常用列表隐藏，JSONL 日志仍留在磁盘上；本插件让你在确认目标后，删除该会话的历史日志和它在工作区、归档及固定列表中的归属。

> [!WARNING]
> 删除后在 DSH 中**无法撤销**。每次操作都需要你明确确认；插件不会自动清理，也不会向模型提供删除工具。

> [!NOTE]
> 这是社区开源插件，不是 DeepSeek 官方发行物，也不受官方背书。请只从本仓库的 [Releases](https://github.com/cjy-Toothless/archived-session-cleaner/releases) 或源码获取，不要安装 npm 上名称相近的第三方包。

## 功能

- **逐条确认**：在已归档会话的“更多”菜单里选择 **永久删除…**，先预检真实状态，再展示目标信息和警告。
- **范围明确**：只删除目标会话的 JSONL 日志目录及其工作区、归档、固定归属，不批量执行。
- **真实状态校验**：仅当会话仍处于归档状态、没有运行中的工作时允许删除；忙碌或已恢复的会话会被拒绝。
- **处理驻留会话**：通过当前 DSH 版本的生命周期卸载空闲驻留会话，避免残留写句柄或删除后落入“未分组”。
- **崩溃后可继续**：用不含对话正文的操作日志记录进度；DSH 退出或客户端断开后，下次加载可继续已确认的删除。
- **离线、无第三方运行时依赖**：Host 只用 Node 内置模块，客户端只使用 DSH 提供的 React 与界面服务。
- **中英文与主题适配**：使用 DSH 语言资源和主题令牌，中英文文案与客户端状态机由自动测试覆盖。

## 兼容性

| 项目 | 要求 |
| --- | --- |
| DeepSeek Harness | **精确匹配 `0.3.0-rc.4`**；其他版本会被清单拒绝，不能假定前后兼容 |
| 会话存储 | DSH 的 **JSONL 后端**，支持 zstd 压缩和未压缩日志；SQLite 后端会被明确拒绝 |
| 已实测环境 | DSH Desktop `0.3.0-rc.4`，Windows（x64），中文深色界面完成真实删除流程 |
| 未验证环境 | Linux、macOS、独立 Web/Headless 部署、其他 DSH 版本，以及英文和浅色界面的实机验收 |
| 开发与测试 | Node.js **24 或更新版本**；只有运行测试和构建发布包时需要，DSH 用户无需单独安装 Node.js |

当前发布版为 **`1.0.3`**。因为释放驻留会话依赖 DSH 的非公开生命周期实现，插件继续在 `engines.dsh` 中精确固定版本；升级 DSH 前请先查看新版兼容性。

## 快速开始

### 从 GitHub Release 安装（推荐）

1. 打开 [最新 Release](https://github.com/cjy-Toothless/archived-session-cleaner/releases/latest)，下载 `archived-session-cleaner-1.0.3.zip` 和 `SHA256SUMS.txt` 到同一目录。
2. 校验文件完整性。在下载目录打开 PowerShell，运行：

   ```powershell
   $archive = '.\archived-session-cleaner-1.0.3.zip'
   $expected = ((Get-Content .\SHA256SUMS.txt -Raw).Trim() -split '\s+')[0]
   (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -eq $expected
   ```

   输出应为 `True`。在带 GNU `sha256sum` 的终端（例如 Git Bash）中也可以运行 `sha256sum -c SHA256SUMS.txt`，期望输出 `archived-session-cleaner-1.0.3.zip: OK`。

3. 解压到一个**不会移动或清理的稳定目录**，例如 `D:\dsh-plugins`：

   ```powershell
   Expand-Archive -LiteralPath .\archived-session-cleaner-1.0.3.zip -DestinationPath D:\dsh-plugins
   ```

   解压后应得到 `D:\dsh-plugins\archived-session-cleaner-1.0.3\package.json`。

4. 在 DSH Desktop 打开 **Plugins → Add plugin**，选择解压出的 `archived-session-cleaner-1.0.3` 文件夹。确认插件 **Archived session cleaner / 已归档会话清理** 已启用。
5. 如果当前窗口还没有出现新菜单，刷新窗口或重新打开一个会话。安装不需要构建，也不需要运行 `npm install`。

> [!IMPORTANT]
> DSH 的本地安装以链接方式引用你选择的目录。安装后请保留该目录，不要删除、移动或把它当作临时缓存清理；否则插件入口会失效。

### 从源码安装

```powershell
git clone https://github.com/cjy-Toothless/archived-session-cleaner.git
```

在 DSH 的 **Plugins → Add plugin** 中选择克隆下来的 `archived-session-cleaner` 文件夹。仓库无需安装依赖或执行构建，源码目录本身就是可加载的 bundle。

### 获取渠道说明

- 本项目**未发布到 npm**。npm 上的 `dsh-archived-session-cleaner` 属于其他项目，与本仓库无关；不要通过 `npm install` 获取本插件。
- 清单内部名保留为 `@local/dsh-archived-session-cleaner`，与本仓库已有的本地链接安装保持兼容，不代表官方作用域包。
- GitHub 自动生成的 `Source code (zip/tar.gz)` 包含完整源码、测试与发布工具；本仓库附加的 `archived-session-cleaner-1.0.3.zip` 是只含运行时文件和文档的可安装发布包，两者用途不同。

## 使用

1. 在 DSH 左侧会话列表中确认目标会话，并先把它**归档**。
2. 打开该会话的“更多”菜单（`…` 或右键），选择 **永久删除…**（英文界面为 **Delete permanently…**）。
3. 读取确认框中的标题、创建时间、警告和删除范围；只有确认无误且按钮为 **永久删除**（**Delete permanently**）时才点击。
4. 等待结果。成功后该行从列表消失，也不能再打开、恢复或搜索到。失败时确认框会保留并显示原因；可重试错误可以安全点击 **重试**。

插件只会在用户明确操作时执行，不会在后台自动删除，也没有模型可调用的删除工具。

## 删除范围与数据安全

删除成功时只会移除：

- 该会话在当前 DSH 配置下的 JSONL 日志目录；
- 该会话在工作区列表、归档集合和固定集合中的归属。

**不会删除**：

- 项目目录、Git worktree、附件或导出文件；
- 该会话的 fork、子会话或其他会话；
- 外部系统中的记录、备份、文件系统快照或存储设备上的残留。

该操作是 DSH 逻辑和文件层面的永久删除，**不是安全擦除**。搜索用的 SQLite FTS 索引是派生数据，会在下次搜索时自动移除已不存在的来源；投影缓存等不可达的附属派生记录可能暂时留存，但不会复活会话。需要清理项目文件或 worktree 时，请使用它们各自的工具。

## 工作方式

- **删除资格**：目标必须明确处于归档状态，并且没有运行中的任务。忙碌会话会被拒绝；插件不会为了换取删除资格而强制停止任务。
- **驻留会话**：刚归档的会话可能仍在 DSH 内存会话表中。插件会先通过当前版本自己的生命周期等待它空闲、关闭日志写入句柄，并从 Agent/Session 注册表移除，然后重新读取真实状态。找不到唯一受支持的生命周期标识时，插件会失败关闭：仍驻留的会话拒绝删除，未驻留的冷会话可以继续。
- **冷会话摘要**：旧归档会话没有实时 Agent。清理归属后，插件通过 DSH 的 `api-session/removed` 通知所有已连接界面丢弃缓存摘要，避免它作为“未分组”会话残留。
- **持久进度**：每次删除先写一份不含对话正文的操作日志，再把整个会话目录移动到 JSONL 根目录同级的 `.archived-session-cleaner/trash/` 隔离。整体顺序为：释放空闲驻留 → 写操作日志 → 隔离目录 → 清理工作区归属 → 物理删除 → 清除日志。被隔离的目录不是回收站。
- **数据最小化**：持久操作日志保存会话 ID、操作 ID 与定位、恢复目标所需的存储信息，不保存对话正文。RPC 响应和错误使用固定错误码与公开消息，不返回宿主绝对路径。本机诊断日志可能由宿主错误堆栈带入本地路径，分享前请先脱敏。

## 失败与恢复

删除流程按阶段持久化，因此窗口关闭、客户端断开或部分步骤失败后可以安全恢复：

- **在移动目录之前失败**：原始日志没有被移动，操作日志会被撤销。
- **在移动目录之后失败**：会话已经离开 DSH 存储根目录，操作日志保留；再次点击删除或重启插件即可继续已确认的操作。
- **恢复时发现状态改变**：如果会话已取消归档、出现运行活动，或路径与记录不再匹配，插件撤销操作日志，保留来源日志与归属，并返回具体原因，不会把跳过报告成成功。
- **来源和隔离目录同时存在，或日志损坏**：插件拒绝猜测路径，只记录警告并保留现场。
- **物理删除或元数据更新失败**：保留待恢复记录并允许重试；成功响应只在相关清理确认完成后返回。

需要人工检查时，状态位于当前 JSONL `root` 的父目录下 `.archived-session-cleaner/`。请先关闭 DSH，备份整个目录后再处理；不要在 DSH 运行时手动删除其中的操作日志。

## 已知限制

- 不是批量清理工具：每次确认只处理一个会话。
- 仅支持当前版本的 JSONL 后端。SQLite 的段会被 fork 共享，不能套用本插件的删除方式；遇到其他存储布局会明确拒绝。
- 升级 DSH 后必须重新验证。释放驻留会话依赖 `0.3.0-rc.4` 的 AgentLoop 与 Cordis 内部实现，后续版本可能改变；当前清单只接受 `0.3.0-rc.4`。
- 工作区注册表在内存中缓存已索引的会话头；文件删除并移除归属后，极端情况下可能需要重启 DSH 才清掉该缓存项，期间不要用旧 ID 再次归档或固定。
- Windows 上被其他进程打开的文件会阻止重命名或删除；此时插件保留操作日志并允许重试，不会绕过失败强行覆盖。
- 仅完成了 Windows 上 DSH Desktop 的实机验收；其他系统尚无验证结论。

## 开发与测试

需要 Node.js 24 或更新版本。Host 只使用 Node 内置模块，客户端由 DSH 模块表提供 React；没有第三方运行时或开发依赖，也没有 `npm install` 步骤。

以下命令只用于源码 checkout。Release ZIP 是可安装运行包，不含 `test/`、`scripts/` 或这些开发脚本所需的文件。

```powershell
npm test
npm run test:real
npm run build:release
```

- `npm test`：使用一次性夹具覆盖删除、拒绝路径、目录联接防护、并发、驻留生命周期释放、元数据失败重试、物理删除失败、崩溃恢复、损坏日志隔离和客户端状态机。测试在仓库上级的 `DataCache/archived-session-cleaner-tests/` 创建临时数据并在结束后清理，不访问真实归档会话。
- `npm run test:real`：仅用于源码 checkout 的维护者测试，需要已安装 DSH `0.3.0-rc.4`，并从 DSH 启动的 shell 运行，使 `DSH_NODE_EXECUTABLE` 和 `DSH_INSTALL_DIR` 可用。启动器会设置 `ELECTRON_RUN_AS_NODE=1`；缺少 `DSH_NODE_EXECUTABLE` 时退出码为 2。它通过真实 DSH 的 Electron Node 直接挂载该安装目录的 JSONL 后端，在仓库上级 `DataCache/` 下创建只属于本次运行的唯一 `archived-session-cleaner-real-*` 目录，验证 zstd 与未压缩两种日志的真实读取、删除和邻居字节不变，结束时只删除本次创建的目录，不访问真实会话。
- `npm run build:release`：按 `package.json` 的 `files` 白名单生成可安装的 `dist/archived-session-cleaner-1.0.3.zip` 和标准 `dist/SHA256SUMS.txt`。发布包不需要先运行测试；同一提交和 `SOURCE_DATE_EPOCH` 下重复构建会得到相同哈希。默认使用 `HEAD` 的提交时间，也可用环境变量 `SOURCE_DATE_EPOCH` 固定 ZIP 时间戳。

发布前回归结果、支持版本与变更详见 [CHANGELOG.md](CHANGELOG.md)。实时界面验收由维护者在隔离的一次性测试会话上完成，不会用真实归档会话做自动测试。

### 项目结构

| 路径 | 作用 |
| --- | --- |
| `index.js` | Host 入口：注册仅 owner 可用的 `/archived-session-cleaner` RPC 通道，启动恢复和清理协调器。 |
| `client.js` | 客户端入口：注册 `sidebar.workspaces.session.menu.item` 菜单项和 `shell.overlay` 确认框，提供中英文与主题样式。 |
| `src/cleaner.js` | 串行删除、驻留释放、隔离、工作区与归档归属清理、崩溃恢复和摘要失效通知。 |
| `src/path-safety.js` | JSONL 路径编码、布局校验、日志记录校验和目标目录约束。 |
| `src/journal.js` | 插件状态目录内的原子操作日志。 |
| `src/resident.js` | 唯一读取 DSH Cordis/AgentLoop 私有生命周期标识的兼容适配器。 |
| `src/rpc.js` | owner 授权与严格请求形状校验。 |
| `scripts/build-release.mjs` | 使用 Node 内置模块构建确定性 ZIP 和 SHA-256 校验和，不引入外部打包依赖。 |
| `scripts/real-backend-integration.mjs` | 可选的隔离真实 JSONL 后端集成测试。 |
| `test/` | Node 内置测试运行器的单元、集成和客户端状态机测试。 |
| `locale/`、`icon.svg`、`cordis.patch.yml` | 本地化展示、图标与 bundle 插入清单。 |
| `dist/` | 本地生成的发布包与校验和，不提交到 Git；官方副本发布在 GitHub Releases。 |

欢迎参与贡献，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告，不要在公开 issue 中附带真实会话日志、令牌或私人路径。

## 更新记录

版本历史见 [CHANGELOG.md](CHANGELOG.md)。当前 `1.0.3` 针对 DSH `0.3.0-rc.4`，已通过自动化单元测试、真实 JSONL 后端 zstd/未压缩两种编码测试，以及真实 DSH Desktop 中一次性会话的归档、预检、确认、永久删除和列表刷新验证。

## 许可证

[MIT](LICENSE) © archived-session-cleaner contributors

[![powered by dsh](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
