# 开发与打包指南

[返回使用指南](../README.md) · [隐私与网络说明](PRIVACY.md)

## 构建 Windows x64

在 Windows x64 安装 Node.js 24 和 npm 后，从仓库根目录运行以下 PowerShell 命令。首次构建需要联网下载 Electron 和 NSIS 工具。

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build:win
```

用 `npm.cmd start` 从源码启动。测试时可先设置 `$env:VEIL_USER_DATA = Join-Path $env:TEMP ([guid]::NewGuid().ToString())`，避免写入日常配置。关闭测试窗口后在当前终端运行 `Remove-Item Env:VEIL_USER_DATA` 恢复默认目录。

- `dist/Veil-Browser-<版本>-Setup-x64.exe` 为当前用户安装，允许选择目录，提供桌面和开始菜单快捷方式。卸载保留个人数据。
- `dist/Veil-Browser-<版本>-win-x64.zip` 需要完整解压后运行 `Veil.exe`。两个版本默认共用 `%APPDATA%\veil-browser`。
- `electron-builder.yml` 配置应用标识、图标、ASAR 和安装选项。更新版本时修改 package.json 并同步 package-lock.json。构建命令不会上传产物。

### 签名发布

普通构建在没有证书时仍会生成未签名文件。发布时通过受保护的环境变量 `WIN_CSC_LINK` 指定代码签名证书 PFX 的绝对路径，通过 `WIN_CSC_KEY_PASSWORD` 注入密码。不要将证书或密码放入仓库。执行 `npm.cmd run build:win:signed`，签名失败会中止构建。使用全新的输出目录或工作副本，避免混入以前的未签名文件。检查下列两项的 Status 均为 Valid，并核对签名者。

```powershell
Get-AuthenticodeSignature -FilePath .\dist\win-unpacked\Veil.exe, .\dist\*-Setup-x64.exe
```

### Windows 回归检查

`npm.cmd test` 运行下文的单元测试和集成测试，包括系统解析、严格 DoH 失败处理和 HTTP、SOCKS5 上游域名传递。在干净的 Windows 测试账户中运行安装程序，确认自定义目录、快捷方式和卸载。按下文的本地身份探针步骤测试两组配置，并用同一测试目录重启核对历史与 Cookie 清理。

## 准备 Linux 环境

- Linux x86-64 桌面，或能启动 Chromium 沙箱的图形测试环境。
- Node.js 24 和 npm。使用 `npm ci` 按 `package-lock.json` 安装依赖。
- 一份解压后的 Electron 45.x Linux x64 官方发行目录，内含可执行文件 `electron`、共享库和 `resources/`。 [Electron 官方发行页](https://github.com/electron/electron/releases)
- 构建 `.deb` 还需要 Bash、`mktemp`、`dpkg-deb` 及常用文件工具。本地身份探针使用 Python 3。

## 运行源码

从项目根目录运行。将示例路径换成 Electron 发行目录中的实际可执行文件。建议用独立数据目录测试设置和清理操作。

```bash
npm ci
veil_electron="/path/to/electron-dist/electron"
veil_profile="$(mktemp -d)"
VEIL_USER_DATA="$veil_profile" "$veil_electron" .
```

当终端的 `PATH` 已能找到 Electron 时，也可以运行 `VEIL_USER_DATA="$veil_profile" npm start`。`npm start` 执行的是 `electron .`，`VEIL_ELECTRON` 由打包脚本读取。

| 环境变量 | 用途 |
| --- | --- |
| `VEIL_USER_DATA` | 覆盖应用数据目录。用同一个路径重启，可核对保存和退出清理。 |
| `VEIL_DEV=1` | 启用开发模式。源码布局通常自动启用。开发模式启用网页日志和右键「检查元素」。 |
| `VEIL_DEBUG=1` | 启动时打印应用位置、可执行文件位置和开发模式判定。 |
| `VEIL_MAXIMIZE=1` | 启动后最大化窗口。 |
| `VEIL_ELECTRON` | 打包输入的 Electron **目录**，默认是 `node_modules/electron/dist`。 |
| `VEIL_ASAR_MODULE` | 可选的 `@electron/asar` 模块路径，用于生成 `resources/app.asar`。 |
| `VEIL_STAGE_DIR` | `.deb` 暂存目录。脚本会先删除该目录及其内容，请使用本次新建的临时目录。 |

### 启动排查

- `electron: not found` 时，用解压后的绝对路径启动，或确认 `command -v electron` 指向预期运行时。
- Electron 被当作 Node 命令处理时，检查是否设置了 `ELECTRON_RUN_AS_NODE`。应用启动需要取消这一环境变量。 [Electron 环境变量](https://www.electronjs.org/docs/latest/api/environment-variables#electron_run_as_node)
- 缺少显示服务或 Chromium 沙箱初始化失败时，在能运行图形会话和渲染进程沙箱的 Linux 桌面使用普通账号测试。已安装的 Debian 包会尝试将其 `chrome-sandbox` 设为 `root:root`、`4755`。 [Electron 进程沙箱](https://www.electronjs.org/docs/latest/tutorial/sandbox)

## 构建与检查 Debian 包

构建从 `package.json` 读取应用版本，输出到 `dist/veil-browser_<版本>_amd64.deb`。同版本的输出路径固定。使用全新的暂存目录，可以避免误用已有目录。

```bash
(
  set -e
  veil_stage="$(mktemp -d)"
  trap 'rm -rf -- "$veil_stage"' EXIT
  VEIL_ELECTRON="/path/to/electron-dist" VEIL_STAGE_DIR="$veil_stage" ./scripts/build-deb.sh
)
```

如果脚本找到 `@electron/asar`，会生成 `/opt/veil-browser/resources/app.asar`。找不到时会将应用放在 `/opt/veil-browser/resources/app/`。两种布局都使用同一个 `veil-browser` 启动器。

```bash
veil_version="$(node -p "require('./package.json').version")"
veil_deb="dist/veil-browser_${veil_version}_amd64.deb"
dpkg-deb -f "$veil_deb" Package Version Architecture
dpkg-deb -c "$veil_deb"
```

检查包内的 `/usr/bin/veil-browser`、`/usr/share/applications/veil-browser.desktop`、两种应用布局之一和 `/usr/share/doc/veil-browser/` 下的文档。发布新版本时，更新 `package.json` 和锁文件中的版本，界面通过 Electron 读取应用版本。安装与卸载命令见[使用指南](../README.md)。

## 代码结构

| 位置 | 职责 |
| --- | --- |
| `src/main/main.js` | 启动本地代理，设置 Electron 会话和请求头，管理窗口、标签页、CDP、IPC 与退出清理。 |
| `src/main/config.js` | 默认值、输入规范化、指纹预设、身份生成与配置持久化。 |
| `src/main/fingerprint.js` | 生成在页面文档创建时运行的覆盖脚本。 |
| `src/main/network.js` | 本地 HTTP/CONNECT 代理、DNS over HTTPS、缓存以及 SOCKS5 / HTTP 上游连接。 |
| `src/main/vault.js` | 本地加密浏览历史及条目管理。 |
| `src/preload/ui-preload.js`、`src/renderer/` | 通过 `window.veil` 调用主进程的浏览器外壳、地址栏和隐私控制台。 |
| `src/pages/`、`src/assets/` | 新标签页、错误页、图标与内嵌字体。 |
| `scripts/build-deb.sh` | 组装 Electron、应用、桌面入口、图标和离线文档。 |

主窗口和网页标签分属不同的 WebContents，均配置了上下文隔离和渲染沙箱，网页标签使用无 preload 的 `WebContentsView`。主进程以主窗口的 WebContents 校验控制台 IPC。页面引擎覆盖通过 CDP 安装，请求级策略通过 Electron 会话的 `webRequest` 应用。

## 验证改动

```bash
npm ci
npm run check
bash -n scripts/build-deb.sh
npm test
```

`npm test` 使用 Node 内置的 `node:test`。用 `npm run test:unit` 可单独检查配置规范化、指纹预设和代理地址校验。用 `npm run test:integration` 可单独验证配置与历史记录的读写、HTTP 转发、CONNECT 隧道、DNS 模式及上游代理。集成测试使用临时数据目录和本机回环端口。

在 Linux 桌面上运行 Electron 冒烟测试。首次执行会下载锁定的 Electron 运行时。也可以通过 `VEIL_TEST_ELECTRON` 指定独立 Electron 发行目录中的可执行文件。

```bash
npm run test:electron
```

冒烟测试用临时浏览器配置启动应用，通过地址栏访问本地页面，检查页面读取的语言和时区、GPC 请求头以及历史记录。

[GitHub Actions 工作流](../.github/workflows/ci.yml)在推送到 `main` 或创建、更新拉取请求时，在 Linux 和 Windows 上运行 Node.js 24 的语法检查、单元测试和集成测试。Linux 作业还会检查 Bash 语法，并以 Xvfb 运行 Electron 冒烟测试。该作业仅为冒烟测试进程传入 `--no-sandbox`。

下表用于继续验证实际 DoH、上游代理、Cookie 清理和安装包等行为。桌面回归时，记录 Electron/Chromium 版本、所选 DNS 模式和代理类型。涉及保存与清理时，用同一个临时数据目录重启后复查。

| 项目 | 手动检查 |
| --- | --- |
| 窗口与导航 | 打开新标签页，访问网页并测试刷新、前进后退和关闭标签页。通过 `Ctrl+B` 打开控制台，切换标签页并检查内容区域布局。 |
| 指纹 | 用下方本地探针查看默认值。切换预设并应用，在刷新后核对时区和语言。打开标签页的 DevTools 会断开该标签的 CDP 连接，请在普通页面中读取结果。 [Electron Debugger 文档](https://www.electronjs.org/docs/latest/api/debugger#event-detach) |
| DNS 与代理 | 在直连模式下用实际公网域名验证 DoH。在受控测试环境中让选用的 DoH 端点暂时不可达，检查严格模式的错误页与状态卡。启用自有上游代理后，重新访问并核对实际出口。 |
| 历史与 Cookie | 访问测试站点后搜索与删除历史，新增、编辑和删除测试 Cookie。用历史条目和有过期时间的测试 Cookie 验证退出清理。启用相应开关，正常关闭后用同一数据目录重启，检查条目是否已清除。 |
| 安装包 | 在 Linux 桌面测试包的安装、菜单入口和首次启动。核对包内的文档路径和链接。 |

### 本地身份探针

在第二个终端执行以下命令，随后在 Veil 打开 `http://127.0.0.1:8765/`。这一页读取基础指纹信号，无需连接外部检测站。测试结束后用 `Ctrl+C` 停止服务。

```bash
(
  set -e
  veil_fixture="$(mktemp -d)"
  trap 'rm -rf -- "$veil_fixture"' EXIT
  cat > "$veil_fixture/index.html" <<'HTML'
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>Veil 本地身份探针</title>
</head>
<body>
  <pre id="result"></pre>
  <script>
    const result = {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: Intl.NumberFormat().resolvedOptions().locale,
      language: navigator.language,
      languages: navigator.languages,
      offsetMinutes: new Date().getTimezoneOffset()
    };

    try {
      const connection = new RTCPeerConnection();
      connection.close();
      result.webrtc = 'available';
    } catch (error) {
      result.webrtc = error.name;
    }

    document.getElementById('result').textContent = JSON.stringify(result, null, 2);
  </script>
</body>
</html>
HTML
  python3 -m http.server 8765 --bind 127.0.0.1 --directory "$veil_fixture"
)
```

默认配置应显示 `America/New_York`、`en-US`、`["en-US", "en"]`、纽约标准时的 `300` 或夏令时的 `240`，以及 WebRTC 的 `NotSupportedError`。切换配置后以实际选项为准。回环地址用于验证页面读数，DNS 模式应另用需要解析的非本地站点验证。

### 历史验证记录

项目此前在 Ubuntu 24.04、Xvfb 1440×900、默认身份下记录过一次 [ippure 环境检测](https://ippure.com/claude)结果。页面读到 `America/New_York`、`en-us, en`、`en-US` 和 `getTimezoneOffset() === 300`，20 项中文字体探针未命中。记录的总分为 2/100，其中 2 分来自当时按 UA 推断的 Emoji 项。结果仅代表该次环境与检测规则。

同批记录中，WebRTC 检测页未报告本地或公网候选地址。本地跨站测试中，开启第三方 Cookie 过滤时未发送测试 Cookie，关闭后同一请求带回测试值。
