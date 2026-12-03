# PostInX 运行、安装与排障指南

> **双端日常协作约定（Windows + macOS）**：以 `main` 为唯一协作主干（不建 `win`/`mac` 长期分支），切换电脑前先执行 `git pull --ff-only origin main`；安装前端依赖优先用 `npm ci` 以保留 `package-lock.json` 中 `win32-x64` 与 `darwin-arm64` 双端可选包。

## 1. 构建产物

### 浏览器扩展（`extension/`）

```powershell
cd D:\project\X-translate\extension
npm install
npm run typecheck
npm run test
npm run build
```

构建产物输出到 `extension/dist/`，已在 `manifest.json` 内置固定公钥 `"key"`，确保本地解压加载后扩展 ID 恒定为 `icphdjpgoejfabfckjnlcphgopogfpgo`。

### Rust Native Messaging 宿主（`native-host/`）

```powershell
cd D:\project\X-translate\native-host
cargo test
cargo build --release
```

生成单个可执行文件 `native-host/target/release/postinx-host.exe`（保持默认 `SUBSYSTEM:CONSOLE`，由 Chrome 115+ 无黑窗隐藏拉起）。

### 一键打包发布包

- **Windows**：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\package-win.ps1
```

会串联执行扩展类型检查/单测/构建、Rust 单测/Release 编译，并输出 `dist/postinx-win-x64.zip`（含 `extension/`、`native-host/` 与一键注册脚本）。

- **macOS (Apple Silicon / Intel，待 Mac 真机实测)**：

```bash
bash scripts/package-mac.sh
```

会在对应架构 Mac 上输出 `dist/postinx-macos-arm64.zip`。

---

## 2. 安装扩展与注册本机 CLI 宿主

### Windows

1. **加载扩展**：打开 Chrome（`chrome://extensions`）或 Edge（`edge://extensions`），开启右上角「开发者模式」，点击「加载已解压的扩展程序」，选择 `extension/dist`（或发行包内的 `extension/`）。
2. **注册 Native Host**（无需管理员权限）：双击运行 [install-win.bat](../native-host/scripts/install-win.bat)（或执行 `powershell -NoProfile -ExecutionPolicy Bypass -File native-host\scripts\install-win.ps1`）。
   - 该脚本会在 `%LOCALAPPDATA%\postinx\com.postinx.host.json` 生成无 BOM UTF-8 清单；
   - 并向 `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.postinx.host` 与 `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.postinx.host` 写入清单绝对路径。
3. **卸载注销**：运行 `powershell -NoProfile -ExecutionPolicy Bypass -File native-host\scripts\uninstall-win.ps1` 清理两项 `HKCU` 注册表项与生成清单。

### macOS

1. **加载扩展**：打开 Mac 版 Chrome 或 Edge 扩展管理页，开启「开发者模式」，加载 `extension/dist`（或发行包内的 `extension/`）。
2. **注册 Native Host**：

```bash
bash native-host/scripts/install-mac.sh
```

脚本会自动赋予可执行权限并尝试解除 Gatekeeper 隔离属性（`xattr -dr com.apple.quarantine`），随后写入 `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.postinx.host.json` 与 Edge 同级目录；卸载运行 `bash native-host/scripts/uninstall-mac.sh`。

---

## 3. 本机 CLI 前置登录

在使用「本机 CLI 额度」前，需至少对下列任一款工具在终端完成一次登录：

- **Codex**：`codex login`（验证：`codex login status` 显示 `Logged in`）
- **Antigravity (`agy`)**：终端运行 `agy`，按提示完成 Google 登录验证
- **OpenCode**：`opencode auth login`（验证：`opencode auth list`）

---

## 4. 常见故障排障

- **扩展提示「未找到本机 CLI 宿主」**
  - 确认已编译 `postinx-host.exe` 并运行过 `install-win.bat`；检查注册表默认值指向的 `com.postinx.host.json` 文件与其中 `path` 字段的 `.exe` 路径均存在。
- **扩展提示「本机宿主拒绝访问（扩展 ID 未匹配）」**
  - 在扩展管理页核对 `PostInX` ID 是否为 `icphdjpgoejfabfckjnlcphgopogfpgo`；确保不要删改 `extension/manifest.json` 的 `"key"` 字段。
- **Chrome PWA 独立窗口未生效**
  - 更新扩展后需在扩展页点击 `↻`，然后彻底关闭 X 独立应用窗口再重开（或按 `Ctrl + Shift + R` 硬刷新）。
- **Antigravity 提示「未登录」或「Authentication required」**
  - 即使桌面端 Antigravity 已登录，独立 `agy` CLI 仍可能需要首次授权；在普通终端执行 `agy` 完成登录即可，或先切换 `Codex` / `OpenCode`。
- **更新扩展与宿主的推荐顺序**
  - 修改扩展源码后重新 `npm run build`，在扩展页点 `↻` 并刷新 `x.com`；修改 Rust 源码后先关掉依赖它的活跃连接（或点击 `↻` 重载扩展后台释放 `.exe` 占用），再运行 `cargo build --release`。
