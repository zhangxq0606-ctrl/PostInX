<div align="center">
  <img src="extension/assets/icon.svg" alt="PostInX Logo" width="88" height="88" />
  <h1>PostInX</h1>
  <p><strong>Write in Chinese on X, convert to natural idiomatic English in one click with lossless restore.</strong></p>
  <p>在桌面端 X（Twitter）发帖/回复框内，用中文输入草稿，一键原地流式转换为地道推特英文，随时无损还原。</p>
  <p>
    <a href="https://postinx.captainxq.me/"><strong>在线交互演示官网</strong></a> ·
    <a href="https://github.com/zhangxq0606-ctrl/PostInX/releases/latest"><strong>下载 Windows 版 v0.1.0</strong></a>
  </p>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
    <span>Chrome / Edge MV3 · Rust Native Messaging · Dual-Channel (Local CLI / API Key)</span>
  </p>
</div>

---

## 核心特性

- **原地流式转换，可控不盲发**
  - 在 X 的发帖框、回复框、引用转发框与 Thread 输入框工具栏旁注入「**译**」（支持 `Alt + T` 快捷键），流式直接写回编辑器。
  - 转换完成后显示「**还原中文**」与「**重写**」，随时一键无损退回原中文草稿；绝不劫持 X 原生发送按钮自动发布。
- **双通道驱动（零 API 费本机 CLI / OpenAI 兼容 API Key）**
  - **本机 CLI 额度**：通过 Chrome Native Messaging 启动轻量 Rust 宿主（`postinx-host.exe`），复用本机已登录的 **Codex**（`app-server`）、**Antigravity**（`agy acp`）或 **OpenCode**（`opencode acp`），支持可用模型读取、会话预热与失败自动回退 API Key。
  - **API Key 直连**：原生支持 DeepSeek 及任意 OpenAI 兼容 `/chat/completions` 接口，无需安装本机宿主即可独立运行。
- **贴合 X 真实写作场景**
  - **回复上下文感知**：在回复弹窗中自动提取被回复原帖正文作只读语境参考，让回复英文更贴合对话语境。
  - **蓝标字数自适应**：区分普通账号（自动约束在 280 字符内）与 X Premium 蓝标账号（关闭字符上限压缩）。
  - **格式与写回安全**：原样保留 `@mention`、`#话题`、链接与代码块；适配新版 X 原生 `<textarea>` 与旧版 Draft.js `EditorState`，写回失败时自动复制到剪贴板兜底。

## 安全与隔离设计

- **MIT 净室实现**：Rust Native Messaging 宿主依据 Chrome Native Messaging、ACP v1 与 Codex `app-server` 公开协议规范从零编写。
- **CLI 只读无工具沙箱**：本地 CLI 均在空临时工作目录拉起，禁用文件读写与终端执行能力，仅做纯文本转换；隐藏子进程拉起无黑窗，`stdin` 断开后 2 秒内清理子进程树。
- **最小权限边界**：API Key 仅保存于扩展本地存储（`chrome.storage.local`），不注入页面主世界；Native Host 清单严格限制固定扩展 ID 的 `allowed_origins`。

## 快速开始（Windows / Chrome & Edge）

### 1. 构建项目

环境要求：Node.js 20+、Rust 工具链（`cargo`）。

```powershell
# 安装扩展依赖并运行一键构建与打包
cd extension
npm install
cd ..
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\package-win.ps1
```

构建完成后将生成：

- 解压扩展目录：`extension/dist/`
- Rust 宿主：`native-host/target/release/postinx-host.exe`
- Windows 分发压缩包：`dist/postinx-win-x64.zip`

### 2. 加载浏览器扩展

1. 打开 `chrome://extensions`（或 `edge://extensions`），开启右上角「**开发者模式**」。
2. 点击「**加载已解压的扩展程序**」，选择 `extension/dist/`。
   - `manifest.json` 已内置固定公钥 `"key"`，确保本地加载后的扩展 ID 恒定为 `icphdjpgoejfabfckjnlcphgopogfpgo`。

### 3. 注册本机 CLI 宿主（可选，仅使用本机 CLI 模式时需要）

双击运行 [`native-host/scripts/install-win.bat`](native-host/scripts/install-win.bat)，或在 PowerShell 中执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File native-host\scripts\install-win.ps1
```

脚本会在 `%LOCALAPPDATA%\postinx\com.postinx.host.json` 生成清单并写入当前用户（`HKCU`）Chrome / Edge Native Messaging 注册表项（无需管理员权限）。如需卸载，运行 `native-host\scripts\uninstall-win.ps1`。

> 若仅使用 **API Key 直连**（如 DeepSeek），无需注册 Native Host，直接在扩展弹窗填入 Key 保存即可使用。

## 验证命令

```powershell
# 扩展类型检查、单测与构建
cd extension
npm run typecheck
npm run test
npm run build

# Rust Native Host 单测与 Release 编译
cd ..\native-host
cargo test
cargo build --release
```

## 目录结构

```text
├── extension/              # Chrome / Edge MV3 扩展（TypeScript + esbuild + Vitest）
│   ├── assets/             # 扩展矢量源码与 PNG 图标资源
│   ├── src/
│   │   ├── bridge.ts       # MAIN world 编辑器状态读写与无损备份还原
│   │   ├── content.ts      # 输入框扫描、按钮注入、回复语境提取与防竞态保护
│   │   ├── background.ts   # 流式翻译调度、CLI 失败自动切 API 兜底
│   │   ├── providers/      # OpenAI 兼容 SSE 与 Chrome Native Messaging 客户端
│   │   ├── shared/         # 精简提示词、设置存储与共用类型
│   │   └── popup/          # 扩展设置弹窗 UI
│   └── tests/              # Vitest 核心单元测试
├── native-host/            # MIT 净室 Rust Native Messaging 宿主
│   ├── src/
│   │   ├── framing.rs      # 4 字节原生序长度帧读写（< 1 MB 校验）
│   │   ├── discovery.rs    # 本机 CLI 探测与无黑窗隔离参数构造
│   │   ├── pool.rs         # 会话池预热与进程树清理
│   │   └── drivers/        # Codex app-server 与 ACP (Antigravity / OpenCode) 驱动
│   └── scripts/            # Windows HKCU Native Host 安装 / 卸载脚本
├── scripts/
│   └── package-win.ps1     # 全链路测试、构建与 Windows 一键打包脚本
├── website/                # 产品官网与在线交互演示台（纯静态，自动部署）
└── docs/
    ├── ARCHITECTURE.md     # 系统架构、模块边界与协议契约
    └── OPERATIONS.md       # 安装、排障与日常运行指南
```

## 相关文档

- 系统架构与协议契约：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 安装、构建与排障指南：[docs/OPERATIONS.md](docs/OPERATIONS.md)

## License

[MIT](LICENSE) © PostInX Contributors
