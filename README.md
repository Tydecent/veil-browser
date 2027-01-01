# Veil 隐迹浏览器

Veil 是面向 Windows x64 和 Ubuntu / Linux 的桌面浏览器。它让网页读取选定的「影子身份」，并通过内置代理管理网页的 DNS 与上游连接。默认身份为 **macOS · 美国纽约 · en-US**，时区偏移随纽约夏令时变化。

- **指纹伪装**覆盖时区、语言、Intl 区域、字体检测、WebRTC、平台标识和部分硬件信号。
- **网络防护**支持智能、严格和系统 DNS 模式，可选 SOCKS5 或 HTTP 上游代理。
- **本机数据管理**支持加密浏览历史、Cookie 编辑和按类型清理。新标签页展示当前身份、网络状态、最近访问和环境检测估算分。

## Windows 安装与启动

运行 `Veil-Browser-<版本>-Setup-x64.exe` 安装到当前用户，或完整解压 Windows ZIP 后打开 `Veil.exe`。默认数据目录为 `%APPDATA%\veil-browser`，卸载时保留。构建和签名步骤见[开发指南](docs/DEVELOPMENT.md#构建-windows-x64)。

## Linux 安装与启动

在 `.deb` 所在目录运行以下命令。软件包面向 Ubuntu / Debian 系的 Linux x86-64 桌面。

```bash
sudo apt install ./veil-browser_1.1.1_amd64.deb
```

安装后，用日常账号从应用菜单打开「Veil 隐迹浏览器」，或在终端运行 `veil-browser`。命令行可以带一个 HTTP 或 HTTPS 地址。应用已在运行时，再执行带网址的命令会把网址打开到现有窗口的新标签页。

```bash
veil-browser https://example.com/
```

程序安装在 `/opt/veil-browser/`，文档安装在 `/usr/share/doc/veil-browser/`。源码启动、构建安装包和验证步骤见[开发与打包指南](docs/DEVELOPMENT.md)。

## 使用隐私控制台

点击地址栏旁的防护徽标，或按 `Ctrl+B`。控制台包含「概览」「指纹」「网络」「历史」「Cookie」和「设置」。

| 操作 | 在哪里设置 |
| --- | --- |
| 切换影子身份 | 在「指纹」中选择预设或修改单项，再点击「应用更改」。应用会尝试刷新已打开的网页。 |
| 选择 DNS 路径 | 在「网络」中选择模式和解析器，再点击「保存 DNS 设置」。默认「智能防泄漏」可能回退到系统 DNS。直连时可用「严格 DoH」让经内置代理的连接在解析失败时中止。 |
| 配置上游代理 | 在「网络 → 上游代理」中选择 SOCKS5 或 HTTP，填写主机与端口，再点击「保存代理设置」。保存后访问一个非本地站点验证连通性。 |
| 管理历史和 Cookie | 在「历史」或「Cookie」中查看和删除记录，也可以在「设置 → 立即清理本机数据」中按类型清理。 |
| 退出时清理 | 在「设置」中启用「退出时清除历史记录」，在「Cookie」中启用「退出时清除 Cookie」。两个选项默认关闭。 |

网站仍能看到当前连接的出口 IP。DoH 保护的是到解析器的查询，影子身份覆盖的是选定的网页信号。各模式的回退顺序、代理边界和数据清理范围见[隐私与网络说明](docs/PRIVACY.md)。

### 在 Veil 之间备份和恢复 Cookie

1. 按 `Ctrl+B` 打开「Cookie」，点击「导出全部 Cookie」。只备份部分条目时，先按域名或名称搜索，核对列表后点击「导出筛选结果」。
2. 设置并再次输入 12 至 256 个字符的备份密码，选择位置保存 `.veilcookies` 文件。请将密码和文件分开保管，忘记密码无法恢复。
3. 在目标 Veil 中点击「导入加密备份」，输入密码并选择文件。核对主机和条目数后确认。导入会处理整个备份，默认保留本机同域名、同路径、同名的 Cookie，需要替换时勾选覆盖。

操作结果显示在按钮下方。分区 Cookie 会跳过，过期条目不会恢复。刷新目标网页查看效果，部分网站仍需重新登录。详见[备份范围与限制](docs/PRIVACY.md#cookie-加密备份)。

### 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl+T` / `Ctrl+W` | 新建 / 关闭当前标签页 |
| `Ctrl+L` | 聚焦地址栏 |
| `Ctrl+R` / `F5` | 刷新当前页面 |
| `Ctrl+B` | 打开或关闭隐私控制台 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 切换到下一个 / 上一个标签页 |
| `Alt+←` / `Alt+→` | 后退 / 前进 |
| `Esc` | 停止正在加载的网页，或关闭控制台内的对话框 |

Veil 使用单窗口多标签。外部网页导航支持 HTTP 和 HTTPS，一般文本输入会交给 DuckDuckGo 搜索。下载保存到系统的下载目录。

## 常见问题

- **DoH 状态停在「等待首次解析」**。保存 DNS 设置后，访问一个需要解析域名的非本地站点，再查看「网络」中的状态卡。访问 `localhost` 不会触发这项检查。
- **严格 DoH 下打不开网页**。先确认所选解析器可以连接。使用固定解析器时，可以改选其他可信的 DoH 服务后重试。启用了上游代理时，先检查代理主机、端口和认证信息。
- **更改后仍读到旧身份**。确认已点击「应用更改」，再新建标签页重新打开网页。检测分数来自页面可见信号，适合比较同一环境中的配置变化。
- **启动时报 Chromium 沙箱错误**。先确认使用日常账号和桌面会话，并参考[开发指南中的启动排查](docs/DEVELOPMENT.md)。安装包的维护脚本会尝试为随包的 `chrome-sandbox` 设置所需属主和权限。

## 数据目录与卸载

「设置 → 关于」显示实际数据目录。Linux 默认使用 `~/.config/veil-browser/`。设置了 `XDG_CONFIG_HOME` 时，使用其中的 `veil-browser/` 子目录。启动前也可通过 `VEIL_USER_DATA` 指向独立目录。 [Electron 数据路径](https://www.electronjs.org/docs/latest/api/app#appgetpathname)

```bash
sudo apt remove veil-browser
```

卸载移除已安装的程序和文档，用户目录中的配置、浏览数据和下载文件由用户管理。迁移或备份时，请在退出应用后处理整个配置目录，并按敏感数据保管。

## 许可

项目声明使用 MIT 许可。安装包内的 Electron 与 Chromium 组件许可见 `/opt/veil-browser/LICENSE` 和 `/opt/veil-browser/LICENSES.chromium.html`。
