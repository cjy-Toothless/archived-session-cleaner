# 已归档会话清理

为 DSH `0.3.0-rc.4` 实现逐条永久删除已归档 JSONL 会话的本地开源插件，当前发布版为 `1.0.3`。

## 目录地图

- `index.js`：注册 Host 插件、依赖与私有 RPC 通道。
- `src/cleaner.js`：串行删除、隔离、工作区元数据清理、崩溃恢复。
- `src/resident.js`：按当前版本生命周期效果标签释放空闲驻留会话的兼容适配器。
- `src/path-safety.js`：JSONL 路径编码、布局校验、日志记录校验。
- `src/journal.js`：插件状态目录内的原子操作日志。
- `src/rpc.js`：owner 授权与严格请求形状校验。
- `client.js`：菜单项、确认框、状态反馈、中英文和样式。
- `scripts/build-release.mjs`：按 `package.json` 的 `files` 白名单生成确定性 Release ZIP 与 SHA-256 校验和。
- `scripts/real-backend-integration.mjs`、`scripts/run-real-backend.mjs`：通过当前 DSH 的 Electron Node 运行真实 JSONL 后端隔离测试。
- `test/`：Node 内置测试运行器的隔离测试夹具与用例。
- `README.md`、`README.en.md`、`CHANGELOG.md`、`CONTRIBUTING.md`、`SECURITY.md`：公开文档与发布历史。
- `.github/workflows/ci.yml`：在 `windows-latest` 上用 Node 24 运行测试并构建发布包。
- `locale/`、`icon.svg`、`package.json`、`cordis.patch.yml`：安装与展示资源。
- `dist/`：生成的发布包和校验和，仅保留在本地与 GitHub Releases，不提交到 Git。

## 命令

- 通过 DSH **Plugins → Add plugin** 安装本目录；不要手改 profile。
- 运行 `npm run build:release`；从项目根执行，期望退出码为 0 并在 `dist/` 生成 `archived-session-cleaner-1.0.3.zip` 与 `SHA256SUMS.txt`；运行时无需构建。
- 运行 `npm test`；从项目根执行，期望所有测试通过且退出码为 0。
- 运行 `npm run test:real`；从具备 `DSH_NODE_EXECUTABLE`、`DSH_INSTALL_DIR` 的 DSH 启动 shell 执行，期望两种编码均 PASS、退出码为 0。
- 在 DSH 中重载插件并刷新当前页面；从已归档会话菜单触发，不要以脚本代替真实界面验收。

## 代码约定

- 使用 UTF-8 无 BOM 与 LF，保留单文件浏览器工厂 `window.__ModuleLoader__.load`。
- 只从 `package.json` 的 `files` 白名单生成发布包；保留 `dist/` 忽略规则，不手写替代 ZIP。
- 仅从 `ctx` 服务读取 Host 状态；不要直接导入 DSH Client 包或新增第三方运行时依赖。
- 只通过 JSONL 后端返回的位置解析目标；禁止从请求体接收路径。
- 只允许 `src/resident.js` 读取 Cordis/AgentLoop 私有生命周期标识；找不到唯一标签时必须失败关闭。
- 区分恢复的“完成”和“跳过”；跳过时禁止返回成功或清理仍然有效的归档与工作区归属。
- 在完成归属清理后发送 `api-session/removed`；禁止只依赖 `session/disposed` 刷新冷会话。
- 只向 RPC 客户端返回固定公开错误码与消息，不向响应、持久记录或普通日志写入对话正文。
- 把持久操作日志视为含本地存储根路径的私有恢复数据；把原始宿主错误堆栈视为可能含本地路径，禁止原样公开。
- 在改动删除顺序前保留“释放空闲驻留 → 持久操作日志 → 隔离 → 元数据清理 → 物理删除 → 清日志”的边界。
- 在客户端用主题令牌和组件内样式；禁止扫描或修改宿主 DOM。

## 边界

- 只删除明确归档、无运行活动且位于受支持 JSONL 目录布局内的单个会话。
- 禁止触碰项目文件、worktree、附件、其他会话、fork 或子会话。
- 禁止用运行中任务的停止流程换取删除资格。
- 禁止修改 SQLite 后端、搜索索引、投影缓存或已打开的数据库。
- 禁止在真实归档会话上进行开发验证；只使用一次性夹具和专用测试会话。
- 禁止把隔离目录宣传为可恢复的回收站或把普通删除宣传为安全擦除。
- 禁止提交 `dist/`、测试夹具或补充的发布临时文件；只在 GitHub Releases 发布经过校验的构建产物。
- 禁止通过 npm 发布、改用官方名义或把本项目描述为 DeepSeek 官方插件；保留 `@local/dsh-archived-session-cleaner` 作为已有本地安装的内部包名。
- 禁止把本机诊断日志、持久操作日志或含本地路径的错误堆栈原样贴到公开 issue；禁止宣称诊断日志绝不含本地路径。

## 验证标准

- 运行 `npm test`，确认全部测试通过、退出码为 0。
- 运行 `npm run build:release`，确认退出码为 0、`dist/SHA256SUMS.txt` 与 ZIP 哈希一致、ZIP 条目仅来自 `files` 白名单且可解压。
- 运行 `node --check client.js`，确认浏览器模块语法通过、退出码为 0。
- 安装后确认插件管理器无警告，页面无槽位崩溃，预检、确认、成功提示与列表刷新在实际界面中可见。
- 在一次性测试会话上删除后，确认其日志目录、状态日志、隔离目录均已移除，邻接会话及工作区文件不变。
- 在英文和中文、浅色和深色下检查菜单、弹窗、失败信息和键盘焦点。

## 已知坑

- DSH 的 JSONL 根目录下项目目录与 ID 目录都经过编码；不要用原始会话 ID 直接拼路径。
- 当前 profile 使用 JSONL；SQLite 的段被 fork 共享，不能套用本插件。
- 工作区注册表在内存中缓存已索引 header；删除文件并移除记录后，需重启才清掉该缓存项，期间不要用旧 ID 再次归档或固定。
- 归档不会自动驱逐刚用过的会话；必须先释放驻留再动文件，否则卸载写入句柄或客户端列表会在删除后留下幽灵会话。
- 旧归档会话可以没有实时 Agent；冷会话删除后不触发 `session/disposed`，必须显式通知界面移除摘要，否则会落入“未分组”。
- Windows 上被其他进程打开的文件会阻止重命名或删除；保留操作日志并重试，不要绕过失败强行覆盖。
- 投影缓存是可选的派生数据，不对其格式做任何直接修改。
- `DataCache/archived-session-cleaner-tests/` 仅用于自动测试临时数据；测试运行器负责清理单个用例。
- `npm run test:real` 只允许删除本次 `mkdtemp` 创建的私有父目录；禁止清理或覆盖共享 `DataCache` 目录、其他克隆或并发运行的夹具。
- npm 上未带作用域的 `dsh-archived-session-cleaner` 是无关第三方项目；不要把本仓库重命名或改写成可通过 npm 安装来“对齐”名字。
- 发布 ZIP 的时间戳默认取 `HEAD` 提交时间；提交全部发布变更后再生成最终包，否则提交前后哈希不同。可用 `SOURCE_DATE_EPOCH` 固定同一时间戳并验证重复构建一致。
