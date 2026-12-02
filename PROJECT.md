# PostInX

## 价值与对象

- 服务对象：以中文为母语、希望灵活选择用中文或地道英文在桌面端 X（Twitter）发帖/回复的创作者与开发者，同时兼顾个人开源作品展示。
- 核心问题：现有「中文写、英文发」插件普遍绑定付费 API Key 或采用机械翻译，且常出现无法先预览改写、易误触或写回 X 编辑器失败导致误发的问题。
- 长期目标：打造轻量、零黑盒、高可控的 X 中文写作转换工具，既能通过本机已登录 AI CLI 零额外 API 费用运行，也能通过 OpenAI 兼容 API Key 开箱即用，形成「浏览器扩展 + 原生 Rust CLI 网关」的清晰开源作品。
- 第一阶段承诺结果：交付桌面端 Chrome / Edge MV3 扩展与 MIT 净室编写的 Rust Native Messaging 宿主，完整打通「X 发帖/回复/引用/Thread 框输入中文 → 点击『译』原地流式转地道英文 → 一键『还原中文』或『重写』 → 手动确认发布」，并支持本机 `Codex` / `Antigravity` / `OpenCode` 额度与 DeepSeek/OpenAI 兼容 API Key 双通道切换。

## 核心使用场景

1. 用户在电脑 Chrome 或 Edge 打开 `x.com`，在发帖框、回复框、引用转发框或 Thread 输入框内用中文输入草稿（含 `@mention`、`#话题`、链接或代码块）。
2. 若希望发中文，直接按 X 原有流程发送，扩展不干预。
3. 若希望发英文，点击输入框工具栏旁注入的「译」按钮（或快捷键 `Alt+T`），扩展原地流式将输入框文字转换为自然地道的推特口语英文，同时在旁侧显示「还原中文」与「重写」按钮。
4. 若对译文不满意，可手动微调、点「重写」，或点「还原中文」无损退回原中文草稿（保留原有 `@` 与链接格式）；确认无误后由用户手动点击 X 原生发布按钮。

## 不可替代体验与约束

- **可控感优先**：绝不强行劫持发送按钮盲发，转换后必须经过用户确认或手动发布，且随时可一键无损还原中文原文。
- **零额外付费可用 + 零本地安装兜底**：既可通过 Native Messaging 复用本机已登录的 `Codex` / `Antigravity` / `OpenCode` 订阅额度，也可在未装本机工具时填入 DeepSeek 等 OpenAI 兼容 API Key 直接运行。
- **极简单一地道风格**：仅使用一套精调的「推特地道口语」提示词，去翻译腔与 AI 讨好腔（不擅自加客套开场或多余标签），原样保留 `@`、`#`、URL 与代码片段。
- **防竞态与写回安全**：生成期间若用户修改输入框则中止覆盖；写回后校验内容与发送按钮状态，失败则把译文复制到剪贴板兜底，绝不误发。
- **账号字数自适应**：设置中区分普通账号（提示词自动压入 280 字符内）与蓝标 Premium（不限字数）。

## 现有解法与项目差异

- **[反转X (flip-for-x)](https://github.com/alchaincyf/flip-for-x)**（MIT）：已验证主世界 Draft.js 状态写入与去讨好腔提示词，但默认直接劫持发送无预览态、偏重阅读互翻且仅绑定 API Key。
- **[TransPost](https://chromewebstore.google.com/detail/transpost-%E7%BF%BB%E8%AF%91%E5%B9%B6%E5%8F%91%E5%B8%83-for-x/nlpencjbndbjcpoomkejlhnbiifaifip)**（闭源）：具备「译」预览还原与剪贴板兜底，但闭源且依赖 Google 兜底或自填 API Key。
- **[沉浸式翻译](https://immersivetranslate.com/zh-Hans/docs/input/)** & **[Typefully](https://typefully.com/pricing)**：前者三连空格易误触且覆盖后无一键回退，后者为独立付费 SaaS 编辑器（AI 需付费订阅）。
- **本项目差异化**：聚焦 X 写作转换单点闭环，把「可控原地流式 + 无损还原」与「Chrome Native Messaging + Rust 净室多 CLI 池化调度（零 API 费）」结合。

## 第一阶段范围

### 包含

- 桌面端 Chrome / Edge MV3 扩展：`x.com` 发帖/回复/引用/Thread 输入框增强（「译 / 还原中文 / 重写」）、`Alt+T` 快捷键、回复场景自动提取被回复原推作只读参考语境、原输入内容无损备份还原、本机 CLI 失败自动切 API Key 兜底，以及一体化 Popup 设置页。
- 净室编写的 MIT Rust Native Messaging 宿主：`Codex`（`app-server`）、`Antigravity`（`agy acp`）、`OpenCode`（`opencode acp`）路径/状态探测、模型列表读取、只读无工具沙箱隔离、会话池与预热、2 秒内 EOF 进程树清理，以及 Windows Chrome/Edge 注册脚本。

### 明确不做

- 不做 X 时间线推文阅读翻译与双语对照改造（用户可用沉浸式翻译等现有阅读插件，避免耗尽本机 CLI 额度）。
- 不提供多档语气下拉、自定义规则清单或复杂提示词工坊。
- 不适配手机端 X 官方 App 或手机浏览器扩展。
- 不接入 `Claude Code`、`Kimi Code` 或其他与本机目标无关的 CLI。
- 不自建云端服务器或账号体系。

## 已确认业务事实

- 目标浏览器为桌面端 Windows Chrome（158+）与 Edge（158+）。
- 本机需支持的 CLI 为 `codex`、`agy`（Antigravity）与 `opencode`；不接 `claude` 与 `kimi`。
- 全仓库采用 `MIT` 开源协议，禁止直接搬运 `AGPL-3.0-only` 源码。

## 成功标准

- 在真实桌面 Chrome / Edge 的 `x.com` 发帖框与回复框输入含 `@`、链接与换行的中文，点击「译」能稳定流式替换为自然英文，且 X 原生发送按钮正常亮起、点「还原中文」能无损恢复原中文与格式。
- 使用本机 `Codex` / `Antigravity` / `OpenCode` 时零黑窗、零 API Key 配置即可出字，关闭浏览器或扩展断开后宿主在 2 秒内干净退出不留孤儿进程。
- 使用 DeepSeek 等 OpenAI 兼容 API Key 时，不启动本地宿主也能独立完成同样流畅的写作转换闭环。
