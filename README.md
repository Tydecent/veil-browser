# Veil 隐迹浏览器

面向 Linux（主要为 Ubuntu）的反追踪桌面浏览器。它不试图“阻止”网站读取环境信息，而是让网站读到一套**前后一致、与真实设备无关的影子身份**：换一个时区、语言、Intl 区域、字体集合和 WebRTC 行为，并用加密 DNS 与上游代理解耦本机的网络出口。

> 默认影子身份：**macOS · 美国纽约 · en-US · UTC−05:00 · 12 款 macOS 字体**  
> 对 `https://ippure.com/claude` 的「Claude 中国用户环境检测」实测得分：**2 / 100（低风险）**，仅剩无法消除的 Emoji 渲染风格 2 分，其余 5 项全部 +0。

---

## 功能一览

| # | 能力 | 实现方式 | 实测结果（默认身份） |
|---|------|----------|----------------------|
| 1 | **WebRTC 泄露反制** | 页面脚本运行前替换 `RTCPeerConnection` / `webkitRTCPeerConnection`（可抛 `NotSupportedError`）；`getUserMedia` / `getDisplayMedia` 拒绝，`enumerateDevices` 返回空；Chromium 启用 `force-webrtc-ip-handling-policy=disable_non_proxied_udp`；支持 阻断 / 仅代理 / 关闭 三档 | `new RTCPeerConnection()` → `NotSupportedError`；`enumerateDevices()` → `[]` |
| 2 | **DNS 区域泄露反制** | 内置本地 HTTP/CONNECT 代理（`127.0.0.1` 随机端口），目标域名由代理通过 **DNS over HTTPS** 解析，Chromium 自身的系统 DNS 不再接触目标域名；支持 智能（境外 DoH 优先，失败回退 AliDNS）/ 严格（只允许境外 DoH，失败即中止）/ 系统 三种模式；支持自定义 DoH；支持 SOCKS5 / HTTP 上游代理（目标域名交由远程代理解析） | 加密 DoH 请求 200；严格模式下境外 DoH 不可达时拒绝连接并显示原因 |
| 3 | **时区标识修改** | CDP `Emulation.setTimezoneOverride` 改写引擎时区（`Intl.DateTimeFormat().resolvedOptions().timeZone`、`Date.toString()` 等全部同步） | `America/New_York`、`Date.toString()` → `GMT-0500 (Eastern Standard Time)` |
| 4 | **首选语言标识修改** | 注入脚本改写 `navigator.language` / `navigator.languages`；CDP `Network.setUserAgentOverride` + 请求头拦截确保 `Accept-Language` 一致 | `en-US` / `["en-US","en"]`，请求头 `en-US,en;q=0.9` |
| 5 | **已安装字体修改** | 拦截 Canvas 2D `font` setter，把字体族归一化为通用族（`monospace`/`sans-serif`/`serif`）；`document.fonts.check` 白名单；`navigator.queryLocalFonts` 返回声明列表的诱饵；可按平台预设（macOS / Windows / Linux）或自定义字体清单 | 20 个中文字体探针全部 `present: false`；ippure 字体项 `none detected +0` |
| 6 | **Intl 区域设置修改** | CDP `Emulation.setLocaleOverride`；`Intl.DateTimeFormat / NumberFormat / Collator / PluralRules / RelativeTimeFormat / ListFormat` 全部跟随 | `en-US`、日期 `12/27/2026, 10:47:58 AM`、数字 `1,234,567.89` |
| 7 | **`getTimezoneOffset()` 偏移修改** | 独立 JS 覆盖 `Date.prototype.getTimezoneOffset`，按所选 IANA 时区做 DST 正确换算；可独立于时区开关单独生效 | `300`（EST）/ `240`（EDT）；关闭时区伪装后仍可单独伪造为 `-540` |
| 8 | **历史记录管理** | 本地 **AES-256-GCM** 加密的 `history.enc`（密钥 `.vault-key`，权限 0600）；支持搜索、单条删除、清空、退出时自动清除开关；45 秒内重复访问合并 | 面板内搜索 / 删除 / 清空 / 退出清理均已验证 |
| 9 | **Cookie 管理** | 按站点分组列出全部 Cookie（含 HttpOnly、SameSite、过期时间），支持新增、编辑、删除、删除整组、清除当前站点、清除全部；第三方 Cookie 请求头剥离 + `Set-Cookie` 剥离；退出时清除开关 | 新增/编辑/删除/清空/取消确认流程全部通过；跨站对照测试：开启阻止 `cookie: null`，关闭后 `cookie: "tp=yes"` |

附加防护：

- **GPC / DNT**：请求头附带 `Sec-GPC: 1`、`DNT: 1`，并同步伪装 `navigator.globalPrivacyControl` / `navigator.doNotTrack`。
- **Referer 裁剪**：同站请求只保留源站（`origin/`），跨站子资源不发送 Referer。
- **UA / 平台 / 硬件 / WebGL**：`navigator.platform`、UA、Client Hints（`userAgentData`）、`hardwareConcurrency`、`deviceMemory`、WebGL `UNMASKED_VENDOR/RENDERER` 与所选平台一致。
- **反脚本检测**：所有被替换的函数/取值器经 `Function.prototype.toString` 代理伪装为 `[native code]`。
- **零遥测**：无统计、无自动更新、无账号、无云同步；配置、Cookie、历史只存在本机数据目录（0750/0600）。

---

## 截图与界面

- 顶部为自绘无边框标题栏（标签条 + 地址栏 + 防护徽标）。
- 新标签页：影子身份卡、防护矩阵、最近访问（读取加密历史）、快速入口、ippure 预估分。
- 右侧滑出「隐私控制台」，分 6 个分区：**概览 / 指纹伪装 / 网络与 DNS / 历史记录 / Cookie / 设置**。
- 错误页会区分普通网络错误与「严格 DoH 模式主动中止」，并给出直达网络设置的入口。

### 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Ctrl+T` | 新标签页 |
| `Ctrl+W` | 关闭当前标签页 |
| `Ctrl+L` | 聚焦地址栏 |
| `Ctrl+R` / `F5` | 刷新 |
| `Ctrl+B` | 打开/关闭隐私控制台 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 切换标签页 |
| `Alt+←` / `Alt+→` | 后退 / 前进 |
| `Esc` | 关闭弹窗 / 停止加载 |

---

## 安装（.deb）

```bash
sudo apt install ./veil-browser_1.0.0_amd64.deb
```

或：

```bash
sudo dpkg -i veil-browser_1.0.0_amd64.deb
```

安装后：

- 应用菜单出现 **Veil 隐迹浏览器**（`/usr/share/applications/veil-browser.desktop`）
- 命令行启动：`veil-browser`（可带 URL 参数：`veil-browser https://ippure.com/claude`）
- 程序位于 `/opt/veil-browser/`，应用代码打包在 `resources/app.asar`
- 应用数据默认位于 `~/.config/veil-browser/`（可用环境变量 `VEIL_USER_DATA=/path` 覆盖）

`postinst` 会把 `/opt/veil-browser/chrome-sandbox` 设为 `root:root 4755`，让 Chromium 沙箱在 Ubuntu 24.04 上无需关闭即可工作。若你的系统仍提示沙箱错误，可用 `veil-browser --no-sandbox` 启动（不推荐，会降低进程隔离）。

---

## 从源码运行与打包

```bash
cd veil-browser
npm install                      # 仅运行时依赖 dns-packet、@leichtgewicht/ip-codec
# 另需一份 Electron 45.x 的 Linux x64 发行目录（本仓库不包含二进制）
VEIL_ELECTRON=/path/to/electron/dist npm start
# 或者把 electron 放到 PATH 后：
electron .
```

打包 `.deb`（需要 Electron 发行目录，例如 `node_modules/electron/dist`）：

```bash
VEIL_ELECTRON=/path/to/electron/dist ./scripts/build-deb.sh
# 产物：dist/veil-browser_1.0.0_amd64.deb
```

开发模式（`VEIL_DEV=1` 或未打包）会开启 DevTools 与页面 console 日志。

---

## 目录结构

```
veil-browser/
├── package.json
├── README.md
├── scripts/build-deb.sh           # 生成 Ubuntu .deb
└── src/
    ├── main/
    │   ├── main.js                # 主进程：窗口、WebContentsView 标签、CDP 注入、webRequest、IPC
    │   ├── config.js              # 平台/时区/语言预设、身份生成（UA、Client Hints、字体集合）、配置读写
    │   ├── fingerprint.js         # 页面级注入脚本（navigator/语言/offset/字体/WebRTC/WebGL/toString 伪装）
    │   ├── network.js             # 本地代理 + DoH 客户端（RFC 8484）+ SOCKS5/HTTP 上游代理
    │   └── vault.js               # AES-256-GCM 加密历史库
    ├── preload/ui-preload.js      # contextBridge 白名单 API（window.veil）
    ├── renderer/                  # 标题栏、地址栏、隐私控制台（index.html / styles.css / app.js）
    ├── pages/newtab.html          # 新标签页
    ├── pages/error.html           # 错误页
    └── assets/                    # 图标与内嵌 UI 字体
```

### 渲染进程安全边界

- 界面页：`contextIsolation: true`、`sandbox: true`、无 Node；仅通过 `window.veil` 的窄接口与主进程通信，所有 IPC 校验 `event.sender === win.webContents`。
- 网页标签：`WebContentsView` + 同样的隔离配置，**没有任何 preload**；禁止 `file:` / `javascript:` / `data:` 等跳转与弹窗，只允许 `http(s)`。
- 界面页 CSP：`default-src 'self'; script-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'`。

---

## 反追踪原理（为什么这样设计）

1. **引擎级覆盖优先**：时区与 Intl 区域直接改 Chromium 引擎（CDP），因此 `Intl`、日期格式化、`Date.toString()` 等成百上千个隐式读取点自动一致，无法被页面用“换一种写法”绕过。
2. **文档开始前注入**：`Page.addScriptToEvaluateOnNewDocument` 保证注入脚本在任何页面脚本之前运行，避免页面先保存原生函数引用。
3. **代理层 DNS**：Chromium 通过本地代理发起连接（CONNECT 域名形式），真实解析只发生在应用内 DoH 客户端，系统 DNS 与本地解析器都看不到目标域名；严格模式下解析失败即拒绝连接，不会“退回系统 DNS”。
4. **一致性优于随机性**：UA、`navigator.platform`、Client Hints、WebGL 渲染器、字体集合全部来自同一平台画像，避免“UA 是 Mac 但字体是 Windows”的破绽；新增/切换预设会重新生成整套身份并热应用到所有标签。
5. **最小化可关联面**：历史加密存储、第三方 Cookie 剥离、Referer 裁剪、GPC/DNT、退出可选清理，减少跨站与本机关的关联线索。

---

## 实测记录（Ubuntu 24.04 沙箱，Xvfb 1440×900）

访问 `https://ippure.com/claude` 的检测结果（默认身份）：

| 信号 | 权重 | 页面读数 | 得分 |
|------|------|----------|------|
| 系统时区 | 30 | `America/New_York` | +0 |
| 浏览器语言 | 24 | `en-us, en` | +0 |
| 已安装中文字体 | 20 | `none detected`（20 个探针全部未命中） | +0 |
| Intl 区域设置 | 10 | `en-US` | +0 |
| 时区偏移 | 8 | `UTC-5`（`getTimezoneOffset() === 300`） | +0 |
| Emoji 渲染风格 | 8 | `Apple style`（由 UA 推断） | +2 |
| **合计** | | | **2 / 100 · 低风险** |

其他实测：

- WebRTC 区显示「未发现真实 IP 泄露 / 暂无 WebRTC 数据，可能浏览器已拦截或禁用 WebRTC 功能」。
- 字体探针页（本地）对 Microsoft YaHei / SimSun / SimHei / PingFang SC / Noto Sans CJK SC / FangSong 等全部返回 `present: false`。
- `Object.getOwnPropertyDescriptor(Navigator.prototype,'userAgent').get.toString()` → `function get userAgent() { [native code] }`。
- 跨站请求（`localhost` → `127.0.0.1`）：`cookie` 被剥离、`referer` 为空；关闭“阻止第三方 Cookie”后同一请求带回 `cookie: "tp=yes"`。

---

## 已知限制与说明

1. **Emoji 项的最低 2 分无法消除**：ippure 用 UA 推断 Emoji 风格，最低档为 Apple 0.25×8≈2 分。任何平台都拿不到 0，因此 2 分是该检测的理论下限。
2. **DNS 区域检测取决于可达的境外 DoH 或上游代理**：如果所处网络无法访问 Cloudflare / Google / Quad9 的 DoH，智能模式会回退到 AliDNS（界面会明确显示「已降级」），此时 browserleaks / ippure 的 DNS 检测会看到国内解析器——这是网络环境限制，不是浏览器在退回系统 DNS。配置可用的 SOCKS5 / HTTP 上游代理后，目标域名完全由代理解析，DNS 检测将反映代理出口的解析器。
3. **本机出口 IP**：浏览器无法改变公网 IP。ippure 页面的「Claude 连通性出口 IP」与 IP 归属地由当前网络决定，不属于 0–100 环境分。
4. **WebGL**：在无 GPU 的虚拟机/Xvfb 中 Chromium 可能不提供 WebGL 上下文（页面读到 `no webgl`）；真实桌面环境下会返回与所选平台一致的 `UNMASKED_VENDOR/RENDERER`。
5. **仅支持 HTTP/HTTPS 导航**：`file:`、`ftp:`、`chrome:`、`javascript:` 等协议一律阻止；不支持扩展、书签同步与多窗口（单窗口多标签）。
6. **配置热更新**：切换指纹预设会重建全部标签页的注入脚本并自动刷新已打开网页（新标签页同样刷新）；未保存的草稿不会生效。
7. **字体伪装边界**：拦截的是 Canvas 字体度量、`document.fonts.check` 与 `queryLocalFonts`；系统级字体列表（如通过原生 API 读取）不在浏览器沙箱可控范围内。

---

## 许可

MIT。内嵌的 Electron 及其组件遵循其各自的开源许可（见 `/opt/veil-browser/LICENSE`）。
