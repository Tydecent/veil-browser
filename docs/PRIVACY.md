# 隐私与网络说明

[返回使用指南](../README.md) · [开发与验证](DEVELOPMENT.md)

新配置目录默认使用纽约 macOS 预设、严格阻断 WebRTC 和自动选择解析器的智能 DNS，上游代理选项为「直连」。浏览历史、第三方 Cookie 过滤、Referer 裁剪和 GPC / DNT 默认开启。退出时清除历史或 Cookie 需要分别启用。

## DNS 与连接路径

Veil 为浏览器会话设置一个监听在 `127.0.0.1` 随机端口的本地 HTTP/CONNECT 代理。以下策略适用于这个代理收到的目标连接。`localhost`、`*.localhost` 等地址使用 Chromium 的代理绕过规则。连接到 IP 地址时，无需针对该 IP 进行目标域名解析。 [Chromium 代理规则](https://chromium.googlesource.com/chromium/src/+/HEAD/net/docs/proxy.md#proxy-bypass-rules)

### 直连时如何选择 DNS

| 「网络」中的模式 | 解析顺序 |
| --- | --- |
| **智能防泄漏**，自动选择 | 并发查询 Cloudflare、Google 和 Quad9。需要回退时先尝试 AliDNS，随后可能使用系统 DNS。 |
| **智能防泄漏**，手动选择 | 优先使用所选 DoH。失败后可以并发尝试其他内置 DoH，其中包括 AliDNS，随后可能使用系统 DNS。 |
| **严格 DoH**，自动选择 | 并发查询 Cloudflare、Google 和 Quad9。无法取得可用地址时，目标连接失败。 |
| **严格 DoH**，手动选择 | 仅使用所选 DoH，包括手动选中的 AliDNS 或自定义端点。无法取得可用地址时，目标连接失败。 |
| **系统 DNS** | 本地代理使用操作系统解析目标域名。 |

- 自动选择会把同一个待查询域名发送给参与并发查询的 DoH 服务。应用会短期缓存 DNS 结果和成功的解析器选择。
- 自定义解析器需要有效的 HTTPS DoH URL，端点应支持 RFC 8484 的 DNS 报文请求。URL 中的账号密码会被拒绝。内置端点有预置 IP，自定义端点使用域名时可能需要系统 DNS 来定位解析器本身。 [RFC 8484](https://www.rfc-editor.org/rfc/rfc8484)
- DoH 加密 Veil 与解析器之间的查询。解析器仍能看到收到的查询。使用 AliDNS 或回退到系统 DNS 时，检测到的解析器归属取决于这条实际路径。

保存后可能显示「等待首次解析」。切换模式后，可先停止正在加载的页面，再访问一个尚未打开的公网域名，在「网络」查看解析状态。回退到 AliDNS 时显示「已降级」，回退到系统 DNS 时显示「系统 DNS（回退）」。严格模式遇到解析器连接故障时，状态卡会显示「DoH 解析不可用」。

### 启用上游代理时

「直连」表示内置代理直接连接目标。配置 SOCKS5 或 HTTP CONNECT 上游后，内置代理优先使用上游，把目标域名交给上游解析。上游自身的主机名可能由本机系统 DNS 解析。上游连接失败时，通过该代理的网页请求也会失败。

在「网络 → 上游代理」中填写主机、端口和可选的认证信息，点击「保存代理设置」。状态卡显示当前选用的路径，实际连通性应通过访问目标站点确认。两种上游代理的握手通过普通 TCP 传输。访问 HTTPS 网站时，到网站的 TLS 连接在隧道内建立。代理服务可以看到目标地址，网站看到的是实际出口 IP。

## 指纹与 WebRTC

「指纹」面板可选择 macOS、Windows 或 Linux 平台预设，并单独调整各项。使用「应用更改」保存后，Veil 会尝试更新标签页的注入配置并重新加载网页。

| 信号 | 覆盖范围 |
| --- | --- |
| 时区与 Intl | 通过 Chromium DevTools Protocol（CDP）设置引擎时区和 Intl 区域。`getTimezoneOffset()` 的网页脚本覆盖可单独开启，使用所选 IANA 时区计算夏令时。关闭单独覆盖时，网页仍会读取引擎的时区偏移。 |
| 语言与平台 | 可同步配置 `navigator.language`、`navigator.languages` 和 `Accept-Language`。UA、平台和 Client Hints 来自所选平台画像。 |
| 字体 | 处理 Canvas 2D 字体度量相关的字体设置、`document.fonts.check()` 和 `queryLocalFonts()`。 |
| 硬件与 WebGL | 可改写 CPU 并发数、设备内存等信号，以及已有 WebGL 上下文报告的非遮蔽厂商与渲染器。 |

| WebRTC 选项 | 实际行为 |
| --- | --- |
| **严格阻断** | 在页面层阻止创建 `RTCPeerConnection`，拒绝媒体采集，将设备枚举结果设为空列表。 |
| **仅允许代理流量** | 配置了上游代理时保留 WebRTC API，继续使用 Chromium 的非代理 UDP 限制。没有上游代理时按严格阻断处理。 |
| **关闭防护** | 关闭页面层的 WebRTC 覆盖。Chromium 的非代理 UDP 限制及应用的媒体权限限制继续生效。 |

字体与 WebGL 的实际渲染还取决于本机字体、GPU 和 Chromium 能力。CDP 初始化失败时，页面可能继续加载，部分覆盖可能未应用。打开 DevTools 会使该标签页的 CDP 连接断开，核对时可新建标签页查看普通页面读数。 [Electron Debugger 文档](https://www.electronjs.org/docs/latest/api/debugger#event-detach)

新标签页和「概览」展示的是本地环境检测估算分。「网络 → 泄露自检」中的按钮会打开外部测试网站。测试站能看到它收到的网络请求和网页信号，分数只反映该网站采用的检测方法。

## 本机数据

「设置 → 关于」显示当前使用的数据目录。备份时请退出应用，保管好访问历史、网站会话与代理凭据。

| 内容 | 存放方式 |
| --- | --- |
| 配置 | `config.json` 保存指纹、DNS、上游代理、隐私开关和界面状态。填写的代理凭据以普通 JSON 字段存放。 |
| 历史 | `history.enc` 使用 AES-256-GCM，密钥文件 `.vault-key` 在同一数据目录。读取历史需要历史文件与对应密钥。最多保留 5,000 条，45 秒内对同一网址的访问可合并。 |
| Cookie 与站点存储 | 由 Chromium 的默认会话管理，主要包括 Cookie、缓存、localStorage、IndexedDB 和 Service Worker 数据。 |

Veil 新建数据目录时使用 `0700`，新建的配置、历史和密钥文件使用 `0600`。已有目录沿用原有的文件系统权限。历史的保护依赖于数据目录和密钥的访问权限。

### Cookie 加密备份

「Cookie」面板可以将全部或匹配搜索条件的 Cookie 导出到自己选择的位置。备份可能包含登录凭据，包括会话 Cookie 和 HttpOnly Cookie。请只导入自己信任的文件。清除浏览器数据或卸载 Veil 时，已导出的文件仍会保留。

- `.veilcookies` 文件使用随机盐和 scrypt 从备份密码派生密钥，通过 AES-256-GCM 加密并验证内容。Veil 不保存密码，也无需复制历史记录的密钥文件。密码错误或文件校验失败时不会写入 Cookie。
- 单个备份最多 10,000 条、32 MiB。导出会跳过分区 Cookie 及无法通过校验的条目。恢复时保留主机或域作用范围、路径、Secure、HttpOnly、SameSite 和原过期时间。会话 Cookie 仍随会话结束失效。
- 导入会跳过无效和过期条目。确认后逐条写入，个别条目被浏览器拒绝时，已成功写入的条目会保留。备份不包含 localStorage、IndexedDB 等站点数据。

### 控制与清理

- 「历史 → 记录浏览历史」控制后续访问的记录。要移除已保存的条目，使用单条删除或「清除全部」。
- 「Cookie」支持新增、编辑、删除、清除当前站点和清除全部 Cookie。清除当前站点按当前主机和其子域匹配。清除 Cookie 可能使对应网站退出登录。
- 「设置 → 立即清理本机数据」提供独立的「浏览历史」「Cookie」「缓存与存储」操作。其中「缓存与存储」清理 Chromium 缓存及站点存储，如 localStorage、IndexedDB 和 Service Worker。「恢复默认隐私配置」只重置设置，仍可通过相应的清理入口删除数据。
- 「退出时清除」在应用正常退出时执行。目前，历史或配置写入失败时，界面可能仍显示成功。终端会记录 `failed to save config` 或 `failed to save history vault`，可用原数据目录重启并复查结果。

「阻止第三方 Cookie」会为识别出的跨站非顶层请求移除 `Cookie` 和响应的 `Set-Cookie`，站点判定取决于内置后缀表和可识别的顶层地址。「裁剪跨站 Referer」对同站子资源只保留来源站点，对识别出的跨站子资源移除 `Referer`。GPC / DNT 通过 `Sec-GPC: 1`、`DNT: 1` 和对应的网页属性表达偏好，由站点决定如何响应。
