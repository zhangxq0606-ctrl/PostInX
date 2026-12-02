# PostInX 项目规则

## 项目定位

- 目标：打造面向桌面浏览器（Chrome / Edge）的 X（Twitter）中文写作转地道英文助手（MIT 开源），在发帖/回复框内提供可控的一键流式转换与无损还原体验，并同时支持「本机 CLI 额度（Chrome Native Messaging + 轻量 Rust 宿主，接入 Codex / Antigravity / OpenCode）」与「OpenAI 兼容 API Key 直连（如 DeepSeek）」。
- 项目根目录：`D:\project\X-translate`

## 事实源导航

| 事实 | 权威位置 |
|---|---|
| 产品定位、范围与业务规则 | `PROJECT.md` |
| 技术架构、模块与公共契约 | `ARCHITECTURE.md` |
| 生命周期、已验证能力与阻塞 | `PROGRESS.md` |
| 安装、构建、Native Host 注册与排障 | `docs/OPERATIONS.md` |
| 活跃 Goal | `PROGRESS.md` 的 `active_goal` 指针；为空时不读取 `goals/` |

## 工作路径

- 读取 `PROGRESS.md` 判断生命周期；`work_status` 暂停或阻塞时保留原生命周期与活跃 Goal。
- `bootstrap` / `foundation-planning` / `foundation-goal`：按项目生命周期资产执行。
- `normal-development`：直接处理普通开发任务，不创建 Goal。
- `evolution-goal`：只执行已确认 Goal 的边界，闭环后返回正常开发。

## 验证入口

- 安装：`cd extension && npm install`；Rust 依赖由 `cd native-host && cargo build --release` 自动拉取（均已实测）
- 构建：`cd extension && npm run build`（产出 `extension/dist/`）与 `cd native-host && cargo build --release`（产出 `native-host/target/release/postinx-host.exe`）；一键打包：`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package-win.ps1`（全链路构建与单测均已实测通过，产出 `dist/postinx-win-x64.zip`）
- 测试：`cd extension && npm run typecheck && npm run test`（`tsc --noEmit` + Vitest 10 项单测通过）与 `cd native-host && cargo test`（Rust 3 项单测通过，均已实测）
- 运行：在 Chrome / Edge 加载 `D:\project\X-translate\extension\dist` 并运行 `native-host\scripts\install-win.bat` 注册 Native Host（阶段 1 API Key 模式已在真实 Chrome `x.com` 实测；阶段 2 `Codex` / `OpenCode` 宿主管道流式已实测，Chrome `x.com` 实机点击待船长验收）

每项验证入口只能是：真实且已验证的命令、`待建立`，或`不适用（原因）`。Foundation 退出前，所有适用命令必须实测；不适用项必须保留原因。

生命周期结构检查使用共享技能中的 `python ~/.agents/skills/project-lifecycle/scripts/validate_project_scaffold.py D:\project\X-translate`（Windows 路径如 `C:\Users\qqmin06\.agents\skills\project-lifecycle\scripts\validate_project_scaffold.py`）；不复制脚本到项目中。

## 项目特有约束

- **MIT 净室实现纪律**：本项目采用 `MIT` 开源协议。Rust Native Messaging 宿主与 CLI 协议调度必须依据公开官方规范（Chrome Native Messaging、ACP v1、Codex `app-server`）全新净室编写，禁止直接复制 `D:\project\podcast-desk` 或 `D:\project\subcast` 的 `AGPL-3.0-only` 源码。
- **X 编辑器写入与无损还原边界**：写回 X 输入框必须在 `"world": "MAIN"` 操作——对新版 X 原生 `<textarea>` 通过原型 `value` setter + `InputEvent` 驱动并备份原字符串，对旧版 Draft.js 通过 `EditorState` 接口操作并备份原 `ContentState` 对象（模拟 `ClipboardEvent('paste')` 仅作降级兜底），禁止仅改普通 DOM 文本；流式期间避免高频 `EditorState.push` 污染撤销栈，写入前剥离零宽字符（保留表情所需的 `\u200D`），写入后校验内容与发送按钮状态，失败绝不自动发帖。
- **Rust Native Messaging 进程隔离与防黑窗红线**：保持 `SUBSYSTEM:CONSOLE`（Chrome 115+ 自动隐藏拉起，禁止改 `windows_subsystem = "windows"` 或套 `.cmd`/`.bat` 包装）；严禁向 `stdout` 打任何日志，拉起 CLI 子进程时必须接管/屏蔽 `stdout`/`stderr` 并加 `CREATE_NO_WINDOW`；使用独立阻塞线程读 `stdin`、独立线程独占写 `stdout`（发送前校验 `< 1 MB`），收到 `stdin` EOF 后须在 2 秒内清理子进程树退出。
- **CLI 纯文本无工具隔离**：接入的 `Codex`、`Antigravity`、`OpenCode` 均须在空临时工作目录启动并禁用文件读写与终端工具能力，仅做纯文本翻译。
- **凭据与权限边界**：API Key 仅保存在扩展本地存储（`chrome.storage.local`），严禁注入 X 页面主世界或写入仓库/日志；Native Host 清单严格限定固定扩展 ID 的 `allowed_origins`（禁用通配符）。

全局行为、安全、授权、Git 与终端规则由自动加载的全局 `AGENTS.md` 提供，本文件不重复，也不得降低其约束。
