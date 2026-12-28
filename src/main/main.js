'use strict';

const {
  app, BrowserWindow, WebContentsView, Menu, ipcMain, session, clipboard, webContents
} = require('electron');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { pathToFileURL } = require('url');

const {
  ConfigStore, buildPersona, defaultConfig, clone,
  PRESETS, PLATFORM_INFO, PLATFORM_FONTS, TIMEZONE_GROUPS, LANGUAGES, buildAcceptLanguage
} = require('./config');
const { buildInjectionScript } = require('./fingerprint');
const { NetworkController } = require('./network');
const { HistoryVault, hostOf } = require('./vault');

const APP_NAME = 'Veil 隐迹浏览器';
const APP_VERSION = app.getVersion();
const CHROME_HEIGHT = 92;
const PANEL_WIDTH = 432;
const UI_FILE = path.join(__dirname, '..', 'renderer', 'index.html');
const UI_PRELOAD = path.join(__dirname, '..', 'preload', 'ui-preload.js');
const NEWTAB_FILE = path.join(__dirname, '..', 'pages', 'newtab.html');
const ERROR_FILE = path.join(__dirname, '..', 'pages', 'error.html');
const NEWTAB_PREFIX = pathToFileURL(NEWTAB_FILE).href;
const ERROR_PREFIX = pathToFileURL(ERROR_FILE).href;
const ICON_FILE = path.join(__dirname, '..', 'assets', 'icon.png');
const IS_DEV = (() => {
  if (process.env.VEIL_DEV === '1') return true;
  try {
    const execDir = path.dirname(process.execPath);
    const appPath = app.getAppPath();
    const packagedLayout = appPath === path.join(execDir, 'resources', 'app.asar') ||
      appPath === path.join(execDir, 'resources', 'app');
    return !packagedLayout;
  } catch (_) { return true; }
})();

app.setName('Veil Browser');
if (process.platform === 'win32') app.setAppUserModelId('org.veilbrowser.desktop');
if (process.platform === 'linux') {
  try { app.setDesktopName('veil-browser.desktop'); } catch (_) {}
}

// Keep all browser data in one predictable, private directory unless overridden for tests.
const DATA_DIR = process.env.VEIL_USER_DATA
  ? path.resolve(process.env.VEIL_USER_DATA)
  : path.join(app.getPath('appData'), 'veil-browser');
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
app.setPath('userData', DATA_DIR);
if (process.env.VEIL_DEBUG === '1') {
  console.log('[veil] appPath=%s execPath=%s isPackaged=%s defaultApp=%s isDev=%s',
    app.getAppPath(), process.execPath, app.isPackaged, !!process.defaultApp, IS_DEV);
}

const store = new ConfigStore(DATA_DIR);
const chromeMajor = String(process.versions.chrome || '130').split('.')[0];
const systemTimezone = (() => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (_) { return 'UTC'; }
})();

// ---------------------------------------------------------------------------
// Chromium privacy hardening switches (must be set before app is ready)
// ---------------------------------------------------------------------------
if (process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0) {
  app.commandLine.appendSwitch('no-sandbox');
}
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch('dns-prefetch-disable');
app.commandLine.appendSwitch('disable-quic');
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');
app.commandLine.appendSwitch('disable-features', [
  'Translate', 'MediaRouter', 'OptimizationHints', 'AutofillServerCommunication',
  'InterestFeedContentSuggestions', 'PrivacySandboxSettings4', 'NetworkTimeServiceQuerying'
].join(','));

// ---------------------------------------------------------------------------
// Runtime state
// ---------------------------------------------------------------------------
let win = null;
let uiLoaded = false;
let vault = null;
let network = null;
let netStatus = null;
let panelOpen = !!store.config.ui.panelOpen;
let activePanel = store.config.ui.lastPanel || 'overview';
let activeTabId = null;
let quitting = false;
let cleanupStarted = false;
let cleanupDone = false;
let cookieBroadcastTimer = null;
let contextMenu = null;

const tabs = new Map();
const tabOrder = [];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function sendToUI(channel, payload) {
  if (win && !win.isDestroyed() && uiLoaded) {
    try { win.webContents.send(channel, payload); } catch (_) {}
  }
}

function broadcast(channel, payload) {
  sendToUI(channel, payload);
}

function toast(message, tone = 'info') {
  sendToUI('ui:toast', { message, tone, at: Date.now() });
}

function publicConfig() {
  return clone(store.config);
}

function isAllowedUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

function hasUpstreamProxy(netCfg) {
  const n = netCfg || {};
  return (n.proxyMode === 'socks5' || n.proxyMode === 'http') && !!n.proxyHost && Number(n.proxyPort) > 0;
}

function isTabContents(wc) {
  for (const tab of tabs.values()) {
    if (!tab.closed && tab.wc === wc) return true;
  }
  return false;
}

function tabFromWebContents(wc) {
  for (const tab of tabs.values()) {
    if (!tab.closed && tab.wc === wc) return tab;
  }
  return null;
}

function headerKey(headers, name) {
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers || {})) {
    if (key.toLowerCase() === lower) return key;
  }
  return null;
}

function headerDelete(headers, name) {
  const key = headerKey(headers, name);
  if (key !== null) delete headers[key];
}

function headerSet(headers, name, value) {
  headerDelete(headers, name);
  headers[name] = value;
}

function safeHost(url) {
  try { return new URL(url).hostname; } catch (_) { return ''; }
}

const MULTI_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.cn', 'net.cn', 'org.cn', 'gov.cn',
  'com.hk', 'com.tw', 'com.mo', 'co.jp', 'ne.jp', 'or.jp', 'com.au', 'net.au',
  'org.au', 'com.br', 'com.sg', 'co.kr', 'co.in', 'com.mx', 'com.tr', 'co.nz',
  'com.ua', 'com.vn', 'co.id', 'com.my', 'com.ph', 'com.pk', 'com.ar', 'com.co',
  'com.pe', 'com.eg', 'com.ng', 'com.sa', 'co.za', 'co.il', 'com.pl', 'com.es',
  'com.fr', 'com.de', 'com.it', 'com.ru', 'co.th', 'com.vn'
]);

function siteOfHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host) return '';
  if (host === 'localhost' || host.endsWith('.localhost')) return host;
  if (net.isIP(host)) return host;
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const two = parts.slice(-2).join('.');
  if (MULTI_SUFFIXES.has(two) && parts.length >= 3) return parts.slice(-3).join('.');
  return two;
}

function normalizeNavigationInput(input) {
  if (typeof input !== 'string') return null;
  let value = input.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) {
    try {
      const u = new URL(value);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.toString();
    } catch (_) { return null; }
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    // Unknown scheme (javascript:, file:, data:, chrome:, etc.) is never loaded.
    if (/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(value)) {
      value = `http://${value}`;
      try { return new URL(value).toString(); } catch (_) { return null; }
    }
    return null;
  }
  if (/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(value) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.localhost(?::\d+)?(?:\/|$)/i.test(value)) {
    try { return new URL(`http://${value}`).toString(); } catch (_) { return null; }
  }
  if (!/\s/.test(value) && (/^[^\s/]+\.[^\s/]+(?::\d+)?(?:\/.*)?$/.test(value) || /^[^\s/]+:\d+(?:\/.*)?$/.test(value) || net.isIP(value))) {
    try {
      const u = new URL(`https://${value}`);
      if (u.hostname && (u.hostname.includes('.') || net.isIP(u.hostname))) return u.toString();
    } catch (_) {}
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(value)}`;
}

// ---------------------------------------------------------------------------
// History vault callback
// ---------------------------------------------------------------------------
function handleVaultChange() {
  broadcast('history:changed', { count: vault ? vault.list().length : 0 });
  refreshNewTabRecents();
}

// ---------------------------------------------------------------------------
// CDP fingerprint engine
// ---------------------------------------------------------------------------
async function cdpSend(tab, method, params = {}) {
  if (!tab || tab.closed || tab.wc.isDestroyed()) throw new Error('标签页已关闭');
  if (!tab.cdp.attached) throw new Error('调试通道未连接');
  return tab.wc.debugger.sendCommand(method, params);
}

async function applyCdpToTab(tab) {
  const fp = store.config.fingerprint;
  const persona = buildPersona(fp, chromeMajor);
  const payload = {
    userAgent: persona.ua,
    platform: persona.navPlatform,
    userAgentMetadata: persona.userAgentMetadata
  };
  if (fp.languageEnabled) payload.acceptLanguage = persona.languages.join(',');
  await cdpSend(tab, 'Network.setUserAgentOverride', payload);

  if (fp.timezoneEnabled) await cdpSend(tab, 'Emulation.setTimezoneOverride', { timezoneId: fp.timezone });
  else await cdpSend(tab, 'Emulation.setTimezoneOverride', { timezoneId: '' });

  if (fp.localeEnabled) await cdpSend(tab, 'Emulation.setLocaleOverride', { locale: fp.locale });
  else await cdpSend(tab, 'Emulation.setLocaleOverride', { locale: '' });

  if (tab.cdp.scriptId) {
    try {
      await cdpSend(tab, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: tab.cdp.scriptId });
    } catch (_) {}
    tab.cdp.scriptId = null;
  }
  // "proxy" WebRTC mode only makes sense with a real upstream proxy; otherwise block outright.
  const fpForScript = fp.webrtcMode === 'proxy' && !hasUpstreamProxy(store.config.network)
    ? { ...fp, webrtcMode: 'block' }
    : fp;
  const source = buildInjectionScript(fpForScript, persona, systemTimezone, { gpc: store.config.privacy.sendGpc });
  const added = await cdpSend(tab, 'Page.addScriptToEvaluateOnNewDocument', { source });
  tab.cdp.scriptId = added.identifier;
}

async function setupTabCdp(tab) {
  const wc = tab.wc;
  try {
    // Chromium in Electron 45 needs a real committed document before the debugger
    // target accepts Page.enable, so every tab bootstraps through about:blank.
    await wc.loadURL('about:blank');
    if (tab.closed) return;
    wc.debugger.attach('1.3');
    tab.cdp.attached = true;
    wc.debugger.on('detach', () => {
      tab.cdp.attached = false;
      tab.cdp.scriptId = null;
    });
    await cdpSend(tab, 'Page.enable');
    await cdpSend(tab, 'Network.enable');
    await applyCdpToTab(tab);
  } catch (err) {
    console.error('[veil] CDP setup failed:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
function tabPrefs() {
  return {
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    spellcheck: false,
    backgroundThrottling: false,
    safeDialogs: true,
    webviewTag: false,
    navigateOnDragDrop: false,
    devTools: IS_DEV
  };
}

function refreshNavFlags(tab) {
  try {
    tab.canGoBack = tab.wc.navigationHistory.canGoBack();
    tab.canGoForward = tab.wc.navigationHistory.canGoForward();
  } catch (_) {
    tab.canGoBack = false;
    tab.canGoForward = false;
  }
}

function wireTabEvents(tab) {
  const wc = tab.wc;
  if (IS_DEV) {
    wc.on('console-message', (...args) => {
      try {
        const d = args[1] && typeof args[1] === 'object' ? args[1] : null;
        const level = d ? d.level : args[1];
        const message = d ? d.message : args[2];
        if (level === 'error' || level === 'warning' || level === 2 || level === 3) {
          console.log(`[veil page:${level}]`, message);
        }
      } catch (_) {}
    });
  }

  wc.on('page-title-updated', (event, title) => {
    event.preventDefault();
    if (tab.closed || tab.showingError) return;
    if (tab.isNewTab) { tab.title = '新标签页'; return; }
    const clean = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    tab.title = clean || hostOf(tab.url) || '未命名页面';
    if (tab.historyId) vault.updateTitle(tab.historyId, tab.title);
    notifyState();
  });

  wc.on('did-start-loading', () => {
    if (tab.closed) return;
    tab.isLoading = true;
    refreshNavFlags(tab);
    notifyState();
  });

  wc.on('did-stop-loading', () => {
    if (tab.closed) return;
    tab.isLoading = false;
    refreshNavFlags(tab);
    notifyState();
  });

  wc.on('did-start-navigation', (event, url, isInPlace, isMainFrame) => {
    if (!isMainFrame || tab.closed) return;
    if (!isInPlace) tab.isLoading = true;
    refreshNavFlags(tab);
    notifyState();
  });

  wc.on('did-navigate', (event, url) => {
    if (tab.closed || tab.initializing) return;
    handleCommittedNavigation(tab, url, false);
  });

  wc.on('did-navigate-in-page', (event, url, isMainFrame) => {
    if (!isMainFrame || tab.closed || tab.initializing) return;
    handleCommittedNavigation(tab, url, true);
  });

  wc.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || tab.closed || tab.initializing) return;
    if (errorCode === -3) return;
    if (typeof validatedURL === 'string' && (validatedURL.startsWith(NEWTAB_PREFIX) || validatedURL.startsWith(ERROR_PREFIX))) return;
    handleLoadFailure(tab, errorCode, errorDescription, validatedURL).catch(() => {});
  });

  wc.on('render-process-gone', (event, details) => {
    if (tab.closed) return;
    handleLoadFailure(tab, -1, `页面进程异常退出 (${details && details.reason ? details.reason : 'unknown'})`, tab.url || '').catch(() => {});
  });

  wc.on('will-navigate', (event, url) => {
    if (tab.closed) return;
    if (url.startsWith(NEWTAB_PREFIX) || url.startsWith(ERROR_PREFIX)) return;
    if (!isAllowedUrl(url)) {
      event.preventDefault();
      toast('已阻止跳转到不支持的地址协议', 'warn');
    }
  });

  wc.on('will-redirect', (event, url) => {
    if (!isAllowedUrl(url)) {
      event.preventDefault();
      toast('已阻止跳转到不支持的地址协议', 'warn');
    }
  });

  wc.on('will-prevent-unload', (event) => {
    event.preventDefault();
  });

  wc.on('before-input-event', (event, input) => handleShortcut(event, input, tab));

  wc.on('context-menu', (event, params) => {
    showTabContextMenu(tab, params);
  });

  wc.setWindowOpenHandler(({ url }) => {
    if (isAllowedUrl(url)) {
      createTab(url, { newtab: false, background: false }).catch(() => {});
    } else if (url.startsWith('phantom://')) {
      handlePhantomUrl(url);
    } else if (url && !url.startsWith('about:')) {
      toast('已阻止弹出不支持的窗口', 'warn');
    }
    return { action: 'deny' };
  });
}

function handlePhantomUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'phantom:') return;
    const section = (u.pathname || '/overview').replace(/^\//, '').split('/')[0] || 'overview';
    setPanel(true, section);
  } catch (_) {}
}

async function handleCommittedNavigation(tab, url, inPage) {
  if (tab.closed) return;
  if (url.includes('#panel=') && (url.startsWith(NEWTAB_PREFIX) || url.startsWith(ERROR_PREFIX))) {
    const section = decodeURIComponent(url.split('#panel=')[1] || 'overview').split('&')[0] || 'overview';
    setPanel(true, section);
    if (inPage) {
      tab.wc.executeJavaScript('history.replaceState(null, "", location.pathname + location.search)').catch(() => {});
    }
    return;
  }
  if (url.startsWith(ERROR_PREFIX)) {
    tab.showingError = true;
    notifyState();
    return;
  }
  if (url.startsWith(NEWTAB_PREFIX)) {
    tab.isNewTab = true;
    tab.showingError = false;
    tab.url = '';
    tab.title = '新标签页';
    tab.historyId = null;
    tab.lastRecordedUrl = '';
    tab.isLoading = false;
    refreshNavFlags(tab);
    hydrateNewTab(tab);
    notifyState();
    return;
  }
  if (!isAllowedUrl(url)) return;

  tab.isNewTab = false;
  tab.showingError = false;
  tab.errorUrl = '';
  tab.url = url;
  if (!inPage) tab.title = hostOf(url) || url;
  else if (!tab.title) tab.title = hostOf(url) || url;
  refreshNavFlags(tab);

  const privacy = store.config.privacy;
  if (privacy.recordHistory) {
    const withoutHash = url.split('#')[0];
    const shouldRecord = !inPage || withoutHash !== tab.lastRecordedUrl;
    if (shouldRecord) {
      let pageTitle = hostOf(url) || url;
      if (inPage) {
        try { pageTitle = (tab.wc.getTitle() || '').trim() || hostOf(url) || url; } catch (_) {}
      }
      tab.historyId = vault.addVisit(url, pageTitle);
      tab.lastRecordedUrl = withoutHash;
    }
  } else {
    tab.historyId = null;
  }
  notifyState();
}

async function handleLoadFailure(tab, errorCode, errorDescription, failedUrl) {
  if (tab.closed) return;
  const target = isAllowedUrl(failedUrl) ? failedUrl : (isAllowedUrl(tab.url) ? tab.url : '');
  if (!target) return;
  tab.showingError = true;
  tab.errorUrl = target;
  tab.url = target;
  tab.isNewTab = false;
  tab.title = '无法访问此页面';
  tab.isLoading = false;
  tab.historyId = null;
  refreshNavFlags(tab);
  notifyState();
  const query = {
    code: String(errorCode), desc: String(errorDescription || ''),
    url: target, dns: netStatus && !netStatus.healthy ? '1' : '0'
  };
  tab.internalNavigating = true;
  try {
    await tab.wc.loadFile(ERROR_FILE, { query });
  } catch (_) {} finally {
    tab.internalNavigating = false;
  }
  if (!tab.closed) {
    tab.showingError = true;
    tab.title = '无法访问此页面';
    tab.isLoading = false;
    refreshNavFlags(tab);
    notifyState();
  }
}

function hydrateNewTab(tab) {
  if (!tab || tab.closed || !tab.isNewTab) return;
  const wc = tab.wc;
  if (wc.isDestroyed()) return;
  const fp = store.config.fingerprint;
  const persona = buildPersona(fp, chromeMajor);
  const payload = {
    config: publicConfig(),
    persona: {
      ua: persona.ua, navPlatform: persona.navPlatform, labels: persona.labels,
      webglRenderer: persona.webglRenderer
    },
    network: netStatus,
    recent: vault ? vault.list().slice(0, 4) : [],
    meta: { version: APP_VERSION, chrome: chromeMajor, systemTimezone }
  };
  wc.executeJavaScript(`window.__veilNewTab && window.__veilNewTab.update(${JSON.stringify(payload)})`).catch(() => {});
}

function refreshNewTabRecents() {
  for (const tab of tabs.values()) {
    if (!tab.closed && tab.isNewTab && !tab.initializing) hydrateNewTab(tab);
  }
}

function refreshAllNewTabs() {
  refreshNewTabRecents();
}

async function loadNewTab(tab) {
  if (tab.closed) return;
  tab.initializing = true;
  tab.isNewTab = true;
  tab.showingError = false;
  tab.url = '';
  tab.title = '新标签页';
  tab.historyId = null;
  tab.lastRecordedUrl = '';
  try {
    await tab.wc.loadFile(NEWTAB_FILE);
  } catch (_) {}
  tab.initializing = false;
  if (tab.closed) return;
  tab.isLoading = false;
  refreshNavFlags(tab);
  hydrateNewTab(tab);
  notifyState();
}

async function navigateTab(tab, url) {
  if (!tab || tab.closed || !isAllowedUrl(url)) return;
  tab.showingError = false;
  tab.errorUrl = '';
  tab.title = hostOf(url) || url;
  tab.isLoading = true;
  notifyState();
  try {
    await tab.wc.loadURL(url);
  } catch (err) {
    // did-fail-load carries the real error details; ERR_ABORTED (-3) is routine.
  }
}

async function createTab(url, options = {}) {
  if (!win || win.isDestroyed()) return null;
  const id = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const view = new WebContentsView({ webPreferences: tabPrefs() });
  try { view.setBackgroundColor('#0B0F14'); } catch (_) {}
  win.contentView.addChildView(view);
  const wc = view.webContents;
  const tab = {
    id, view, wc, url: '', title: '新标签页', isLoading: false, isNewTab: true,
    showingError: false, errorUrl: '', canGoBack: false, canGoForward: false,
    initializing: true, internalNavigating: false, closed: false,
    cdp: { attached: false, scriptId: null }, historyId: null, lastRecordedUrl: '',
    createdAt: Date.now()
  };
  tabs.set(id, tab);
  tabOrder.push(id);
  if (!options.background || !activeTabId) activeTabId = id;
  wireTabEvents(tab);
  layoutViews();

  await setupTabCdp(tab);
  if (tab.closed) return id;

  tab.initializing = false;
  if (options.newtab || !url) {
    await loadNewTab(tab);
  } else if (isAllowedUrl(url)) {
    await navigateTab(tab, url);
  } else {
    await loadNewTab(tab);
  }
  if (!tab.closed) {
    layoutViews();
    notifyState();
  }
  return id;
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  const wasActive = activeTabId === id;
  tab.closed = true;
  tabs.delete(id);
  const idx = tabOrder.indexOf(id);
  if (idx !== -1) tabOrder.splice(idx, 1);
  try { if (tab.wc.debugger.isAttached()) tab.wc.debugger.detach(); } catch (_) {}
  try { win.contentView.removeChildView(tab.view); } catch (_) {}
  try { tab.wc.close(); } catch (_) {}
  if (wasActive) {
    const nextId = tabOrder[Math.min(idx, tabOrder.length - 1)] || null;
    activeTabId = nextId;
    if (!nextId) {
      createTab(null, { newtab: true }).catch(() => {});
      return;
    }
  }
  layoutViews();
  notifyState();
}

function activateTab(id) {
  if (!tabs.has(id)) return;
  activeTabId = id;
  layoutViews();
  notifyState();
  const tab = tabs.get(id);
  if (tab && !tab.closed) {
    try { tab.wc.focus(); } catch (_) {}
  }
}

function cycleTab(direction) {
  if (!tabOrder.length) return;
  const current = tabOrder.indexOf(activeTabId);
  const next = (current + direction + tabOrder.length) % tabOrder.length;
  activateTab(tabOrder[next]);
}

function reloadTab(tab) {
  if (!tab || tab.closed) return;
  if (tab.isNewTab) { loadNewTab(tab); return; }
  if (tab.showingError) { navigateTab(tab, tab.errorUrl || tab.url); return; }
  try { tab.wc.reload(); } catch (_) {}
}

function goBack(tab) {
  if (!tab || tab.closed || tab.isNewTab) return;
  try { if (tab.wc.navigationHistory.canGoBack()) tab.wc.navigationHistory.goBack(); } catch (_) {}
}

function goForward(tab) {
  if (!tab || tab.closed || tab.isNewTab) return;
  try { if (tab.wc.navigationHistory.canGoForward()) tab.wc.navigationHistory.goForward(); } catch (_) {}
}

function layoutViews() {
  if (!win || win.isDestroyed()) return;
  let width = 0, height = 0;
  try { [width, height] = win.getContentSize(); } catch (_) { return; }
  const contentWidth = Math.max(0, width - (panelOpen ? PANEL_WIDTH : 0));
  const contentHeight = Math.max(0, height - CHROME_HEIGHT);
  for (const tab of tabs.values()) {
    try {
      const active = tab.id === activeTabId;
      tab.view.setVisible(active);
      if (active) {
        tab.view.setBounds({ x: 0, y: CHROME_HEIGHT, width: contentWidth, height: contentHeight });
      }
    } catch (_) {}
  }
}

function buildState() {
  const active = tabs.get(activeTabId) || null;
  const tabList = [];
  for (const id of tabOrder) {
    const t = tabs.get(id);
    if (!t) continue;
    tabList.push({
      id: t.id, title: t.title, url: t.isNewTab ? '' : t.url, isNewTab: t.isNewTab,
      isLoading: t.isLoading, showingError: t.showingError,
      canGoBack: t.canGoBack, canGoForward: t.canGoForward
    });
  }
  return {
    tabs: tabList,
    activeTabId,
    panelOpen,
    panelSection: activePanel,
    maximized: win && !win.isDestroyed() ? win.isMaximized() : false,
    nav: active ? {
      url: active.isNewTab ? '' : active.url, title: active.title, isNewTab: active.isNewTab,
      isLoading: active.isLoading, showingError: active.showingError,
      canGoBack: active.canGoBack, canGoForward: active.canGoForward,
      secure: /^https:\/\//i.test(active.url || '')
    } : {
      url: '', title: '', isNewTab: true, isLoading: false, showingError: false,
      canGoBack: false, canGoForward: false, secure: false
    }
  };
}

function notifyState() {
  sendToUI('state:update', buildState());
}

function setPanel(open, section) {
  panelOpen = !!open;
  if (section && typeof section === 'string') activePanel = section;
  store.updateUi({ panelOpen, lastPanel: activePanel });
  layoutViews();
  notifyState();
}

// ---------------------------------------------------------------------------
// Shortcuts & context menu
// ---------------------------------------------------------------------------
function handleShortcut(event, input, tab) {
  if (!input || input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  const key = String(input.key || '').toLowerCase();
  if (ctrl && !input.alt && key === 't') {
    event.preventDefault();
    createTab(null, { newtab: true }).catch(() => {});
  } else if (ctrl && !input.alt && key === 'w') {
    event.preventDefault();
    if (tab) closeTab(tab.id);
  } else if (ctrl && !input.alt && key === 'l') {
    event.preventDefault();
    sendToUI('ui:focus-address');
  } else if (ctrl && !input.alt && key === 'r') {
    event.preventDefault();
    reloadTab(tab);
  } else if (ctrl && !input.alt && key === 'b') {
    event.preventDefault();
    setPanel(!panelOpen, activePanel);
  } else if (ctrl && key === 'tab') {
    event.preventDefault();
    cycleTab(input.shift ? -1 : 1);
  } else if (key === 'f5') {
    event.preventDefault();
    reloadTab(tab);
  } else if (input.alt && key === 'arrowleft') {
    event.preventDefault();
    goBack(tab);
  } else if (input.alt && key === 'arrowright') {
    event.preventDefault();
    goForward(tab);
  } else if (key === 'escape' && tab && tab.isLoading) {
    event.preventDefault();
    try { tab.wc.stop(); } catch (_) {}
  }
}

function showTabContextMenu(tab, params) {
  if (!win || win.isDestroyed()) return;
  const template = [];
  if (params.linkURL && isAllowedUrl(params.linkURL)) {
    template.push({ label: '在新标签页中打开链接', click: () => createTab(params.linkURL, { newtab: false }).catch(() => {}) });
    template.push({ label: '复制链接地址', click: () => clipboard.writeText(params.linkURL) });
    template.push({ type: 'separator' });
  }
  if (params.isEditable) {
    template.push({ label: '撤销', role: 'undo' }, { label: '重做', role: 'redo' }, { type: 'separator' });
    template.push({ label: '剪切', role: 'cut' }, { label: '复制', role: 'copy' }, { label: '粘贴', role: 'paste' }, { label: '全选', role: 'selectAll' });
  } else if (params.selectionText) {
    template.push({ label: '复制', role: 'copy' });
  }
  if (template.length) template.push({ type: 'separator' });
  template.push({ label: '后退', enabled: tab.canGoBack, click: () => goBack(tab) });
  template.push({ label: '前进', enabled: tab.canGoForward, click: () => goForward(tab) });
  template.push({ label: '刷新', click: () => reloadTab(tab) });
  template.push({ type: 'separator' });
  template.push({ label: '检查元素', visible: IS_DEV, click: () => { try { tab.wc.inspectElement(params.x, params.y); } catch (_) {} } });
  template.push({ label: '隐私控制台', click: () => setPanel(true, activePanel) });
  try {
    contextMenu = Menu.buildFromTemplate(template);
    contextMenu.popup({ window: win });
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// Network privacy (local proxy, headers, permissions, downloads)
// ---------------------------------------------------------------------------
async function setupSessionPrivacy() {
  const ses = session.defaultSession;
  const allowPermissions = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock']);

  ses.setPermissionRequestHandler((wc, permission, callback) => {
    callback(allowPermissions.has(permission) && isTabContents(wc));
  });
  ses.setPermissionCheckHandler((wc, permission) => {
    return allowPermissions.has(permission) && (!wc || isTabContents(wc));
  });
  ses.setDevicePermissionHandler(() => false);
  try { ses.setSpellCheckerEnabled(false); } catch (_) {}
  try { ses.setDisplayMediaRequestHandler((request, callback) => { callback({}); }); } catch (_) {}

  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      const headers = details.requestHeaders || {};
      const privacy = store.config.privacy;
      if (privacy.sendGpc) {
        headerSet(headers, 'DNT', '1');
        headerSet(headers, 'Sec-GPC', '1');
      }
      const fpNow = store.config.fingerprint;
      if (fpNow.languageEnabled) {
        const langs = Array.isArray(fpNow.languages) && fpNow.languages.length ? fpNow.languages : [fpNow.language];
        headerSet(headers, 'Accept-Language', buildAcceptLanguage(langs));
      }
      let topUrl = '';
      try {
        const wc = details.webContentsId ? webContents.fromId(details.webContentsId) : null;
        if (wc) topUrl = wc.getURL() || '';
      } catch (_) {}
      const topHost = safeHost(topUrl);
      const reqHost = safeHost(details.url);
      const topSite = siteOfHost(topHost);
      const reqSite = siteOfHost(reqHost);
      const thirdParty = details.resourceType !== 'mainFrame' && topSite && reqSite && topSite !== reqSite;

      if (privacy.trimReferrer && details.resourceType !== 'mainFrame') {
        const refKey = headerKey(headers, 'referer');
        if (refKey) {
          try {
            const refUrl = new URL(String(headers[refKey]));
            if (thirdParty) headerDelete(headers, 'referer');
            else if (refUrl.pathname !== '/' || refUrl.search || refUrl.hash) headerSet(headers, 'Referer', `${refUrl.origin}/`);
          } catch (_) {}
        }
      }
      if (privacy.blockThirdPartyCookies && thirdParty) {
        headerDelete(headers, 'cookie');
      }
      callback({ requestHeaders: headers });
    } catch (_) {
      callback({ requestHeaders: details.requestHeaders });
    }
  });

  ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      const privacy = store.config.privacy;
      if (privacy.blockThirdPartyCookies && details.resourceType !== 'mainFrame' && details.responseHeaders) {
        let topUrl = '';
        try {
          const wc = details.webContentsId ? webContents.fromId(details.webContentsId) : null;
          if (wc) topUrl = wc.getURL() || '';
        } catch (_) {}
        const topSite = siteOfHost(safeHost(topUrl));
        const reqSite = siteOfHost(safeHost(details.url));
        if (topSite && reqSite && topSite !== reqSite) {
          headerDelete(details.responseHeaders, 'set-cookie');
        }
      }
      callback({ responseHeaders: details.responseHeaders });
    } catch (_) {
      callback({ responseHeaders: details.responseHeaders });
    }
  });

  ses.cookies.on('changed', () => {
    if (cookieBroadcastTimer) return;
    cookieBroadcastTimer = setTimeout(() => {
      cookieBroadcastTimer = null;
      broadcast('cookies:changed', { at: Date.now() });
    }, 250);
  });

  ses.on('will-download', (event, item) => {
    try {
      const dir = app.getPath('downloads');
      fs.mkdirSync(dir, { recursive: true });
      const safeName = String(item.getFilename() || 'download.bin').replace(/[\\/:*?"<>|]/g, '_');
      let target = path.join(dir, safeName);
      let counter = 1;
      while (fs.existsSync(target)) {
        const ext = path.extname(safeName);
        const base = path.basename(safeName, ext);
        target = path.join(dir, `${base} (${counter})${ext}`);
        counter += 1;
      }
      item.setSavePath(target);
      item.once('done', (e, state) => {
        if (state === 'completed') toast(`下载完成：${path.basename(target)}`, 'success');
        else if (state === 'interrupted') toast('下载中断', 'warn');
      });
    } catch (_) {}
  });

  await ses.setProxy({
    mode: 'fixed_servers',
    proxyRules: `http://127.0.0.1:${network.port}`,
    proxyBypassRules: '<local>, *.localhost'
  });
}

// ---------------------------------------------------------------------------
// Cookie helpers
// ---------------------------------------------------------------------------
function cookieToUrl(c) {
  let domain = String(c.domain || '').trim().replace(/^\./, '');
  if (!domain) throw new Error('Cookie 缺少域名');
  if (net.isIPv6(domain)) domain = `[${domain}]`;
  if (!/^[a-zA-Z0-9.\-:\[\]_]+$/.test(domain)) throw new Error('Cookie 域名格式无效');
  const p = String(c.path || '/');
  return `${c.secure ? 'https' : 'http'}://${domain}${p.startsWith('/') ? p : `/${p}`}`;
}

function normalizeCookie(c) {
  return {
    name: c.name || '',
    value: c.value || '',
    domain: c.domain || '',
    path: c.path || '/',
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    session: !!c.session,
    expirationDate: typeof c.expirationDate === 'number' ? c.expirationDate : null,
    sameSite: c.sameSite || 'unspecified',
    hostOnly: !String(c.domain || '').startsWith('.')
  };
}

function validateCookieInput(input) {
  const c = input && typeof input === 'object' ? input : {};
  const name = String(c.name || '');
  const value = String(c.value || '');
  let domain = String(c.domain || '').trim().toLowerCase();
  const cookiePath = String(c.path || '/').trim() || '/';
  const sameSite = ['unspecified', 'no_restriction', 'lax', 'strict'].includes(c.sameSite) ? c.sameSite : 'unspecified';
  const session = !!c.session;
  const secure = !!c.secure;
  const httpOnly = !!c.httpOnly;

  if (!name) return { error: '请填写 Cookie 名称' };
  if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) return { error: 'Cookie 名称只能包含 ASCII 字母、数字及令牌符号，不能含空格或分号' };
  if (/[\r\n\0]/.test(value)) return { error: 'Cookie 值不能包含换行符' };
  if (value.length > 4096) return { error: 'Cookie 值过长（最多 4096 字符）' };
  if (!domain) return { error: '请填写 Cookie 域名' };
  if (!/^\.?[a-z0-9](?:[a-z0-9\-._:]*[a-z0-9])?$/.test(domain) && !net.isIPv6(domain.replace(/^\./, ''))) {
    return { error: 'Cookie 域名格式无效（不要包含协议、路径或端口）' };
  }
  if (domain.startsWith('.') && domain.length < 3) return { error: 'Cookie 域名格式无效' };
  if (domain.replace(/^\./, '').includes('..')) return { error: 'Cookie 域名格式无效' };
  if (!cookiePath.startsWith('/')) return { error: 'Cookie 路径必须以 / 开头' };
  if (sameSite === 'no_restriction' && !secure) return { error: 'SameSite=None 必须同时启用 Secure' };
  let expirationDate;
  if (!session) {
    const exp = Number(c.expirationDate);
    if (!Number.isFinite(exp) || exp <= Date.now() / 1000 + 1) return { error: '过期时间必须晚于当前时间' };
    expirationDate = exp;
  }
  const details = { url: cookieToUrl({ domain, path: cookiePath, secure }), name, value, domain, path: cookiePath, secure, httpOnly, sameSite };
  if (!session) details.expirationDate = expirationDate;
  return { cookie: details };
}

function currentSiteHost() {
  const tab = tabs.get(activeTabId);
  if (!tab || tab.isNewTab || !isAllowedUrl(tab.url)) return '';
  return safeHost(tab.url) || '';
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function registerIpc() {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!win || win.isDestroyed() || event.sender !== win.webContents) {
        return { ok: false, error: '未授权的调用来源' };
      }
      try {
        return await fn(...args);
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    });
  };

  handle('app:bootstrap', async () => ({
    config: publicConfig(),
    presets: PRESETS,
    platformInfo: PLATFORM_INFO,
    platformFonts: PLATFORM_FONTS,
    timezones: TIMEZONE_GROUPS,
    languages: LANGUAGES,
    meta: {
      name: APP_NAME, version: APP_VERSION, electron: process.versions.electron,
      chrome: process.versions.chrome, chromeMajor, systemTimezone,
      dataDir: DATA_DIR, isDev: IS_DEV
    },
    networkStatus: netStatus,
    state: buildState()
  }));

  handle('tabs:action', async (action, payload = {}) => {
    const tab = payload.tabId ? tabs.get(payload.tabId) : tabs.get(activeTabId);
    switch (action) {
      case 'new': {
        const target = typeof payload.url === 'string' && isAllowedUrl(payload.url) ? payload.url : null;
        createTab(target, { newtab: !target, background: !!payload.background }).catch(() => {});
        break;
      }
      case 'close':
        closeTab(payload.tabId || activeTabId);
        break;
      case 'activate':
        if (payload.tabId) activateTab(payload.tabId);
        break;
      case 'navigate': {
        const normalized = normalizeNavigationInput(payload.input !== undefined ? payload.input : payload.url);
        if (!normalized) { toast('不支持的地址协议，请输入 http(s) 网址或搜索内容', 'warn'); return { ok: false, error: 'unsupported_url' }; }
        if (tab) navigateTab(tab, normalized).catch(() => {});
        else createTab(normalized, { newtab: false }).catch(() => {});
        break;
      }
      case 'back':
        goBack(tab);
        break;
      case 'forward':
        goForward(tab);
        break;
      case 'reload':
        reloadTab(tab);
        break;
      case 'stop':
        try { if (tab) tab.wc.stop(); } catch (_) {}
        break;
      case 'home':
        if (tab) loadNewTab(tab).catch(() => {});
        else createTab(null, { newtab: true }).catch(() => {});
        break;
      case 'open-panel':
        setPanel(true, payload.section || activePanel);
        break;
      case 'toggle-panel':
        setPanel(!panelOpen, payload.section || activePanel);
        break;
      case 'close-panel':
        setPanel(false, activePanel);
        break;
      default:
        return { ok: false, error: '未知的标签页操作' };
    }
    return { ok: true };
  });

  handle('config:saveFingerprint', async (raw) => {
    const fp = store.updateFingerprint(raw);
    for (const tab of tabs.values()) {
      if (tab.closed || !tab.cdp.attached) continue;
      try { await applyCdpToTab(tab); } catch (_) {}
    }
    for (const tab of tabs.values()) {
      if (tab.closed) continue;
      if (tab.isNewTab) {
        // Reload so the new injection script (language / offset / fonts) takes effect.
        try { tab.wc.reload(); } catch (_) {}
      } else if (!tab.showingError && isAllowedUrl(tab.url)) {
        try { tab.wc.reload(); } catch (_) {}
      }
    }
    broadcast('config:changed', publicConfig());
    refreshAllNewTabs();
    toast('指纹配置已应用，网页已按新身份重新加载', 'success');
    return { ok: true, fingerprint: fp, persona: buildPersona(fp, chromeMajor) };
  });

  handle('config:saveNetwork', async (raw) => {
    const hadProxy = hasUpstreamProxy(store.config.network);
    const cfg = store.updateNetwork(raw);
    const hasProxy = hasUpstreamProxy(cfg);
    network.refreshStatus();
    try { await session.defaultSession.closeAllConnections(); } catch (_) {}
    if (hadProxy !== hasProxy) {
      // WebRTC "proxy" mode depends on a live upstream proxy; refresh injected scripts.
      for (const tab of tabs.values()) {
        if (tab.closed || !tab.cdp.attached) continue;
        try { await applyCdpToTab(tab); } catch (_) {}
      }
      for (const tab of tabs.values()) {
        if (tab.closed || tab.showingError) continue;
        if (tab.isNewTab || isAllowedUrl(tab.url)) { try { tab.wc.reload(); } catch (_) {} }
      }
    }
    broadcast('config:changed', publicConfig());
    broadcast('net:status', netStatus);
    refreshAllNewTabs();
    toast(hasProxy ? '上游代理已启用，目标域名将交由代理解析' : '网络与 DNS 设置已更新', 'success');
    return { ok: true, network: cfg, status: netStatus };
  });

  handle('config:savePrivacy', async (raw) => {
    const beforeGpc = store.config.privacy.sendGpc;
    const cfg = store.updatePrivacy(raw);
    if (cfg.sendGpc !== beforeGpc) {
      // GPC / DNT is baked into the page-level injection script, so refresh live pages.
      for (const tab of tabs.values()) {
        if (tab.closed || !tab.cdp.attached) continue;
        try { await applyCdpToTab(tab); } catch (_) {}
      }
      for (const tab of tabs.values()) {
        if (tab.closed || tab.isNewTab || tab.showingError) continue;
        if (isAllowedUrl(tab.url)) { try { tab.wc.reload(); } catch (_) {} }
      }
    }
    broadcast('config:changed', publicConfig());
    refreshAllNewTabs();
    return { ok: true, privacy: cfg };
  });

  handle('config:reset', async () => {
    store.reset();
    panelOpen = false;
    activePanel = 'overview';
    store.updateUi({ panelOpen, lastPanel: activePanel });
    for (const tab of tabs.values()) {
      if (tab.closed || !tab.cdp.attached) continue;
      try { await applyCdpToTab(tab); } catch (_) {}
    }
    for (const tab of tabs.values()) {
      if (tab.closed) continue;
      if (tab.isNewTab) { try { tab.wc.reload(); } catch (_) {} }
      else if (!tab.showingError && isAllowedUrl(tab.url)) { try { tab.wc.reload(); } catch (_) {} }
    }
    network.refreshStatus();
    try { await session.defaultSession.closeAllConnections(); } catch (_) {}
    broadcast('config:changed', publicConfig());
    broadcast('net:status', netStatus);
    layoutViews();
    notifyState();
    refreshAllNewTabs();
    toast('已恢复默认隐私配置', 'success');
    return { ok: true, config: publicConfig() };
  });

  handle('history:list', async () => ({ ok: true, entries: vault.list() }));
  handle('history:delete', async (id) => ({ ok: vault.remove(String(id || '')) }));
  handle('history:clear', async () => ({ ok: true, cleared: vault.clear() }));

  handle('cookies:list', async () => {
    const list = await session.defaultSession.cookies.get({});
    const mapped = list.map(normalizeCookie).sort((a, b) => {
      const da = a.domain.replace(/^\./, '');
      const db = b.domain.replace(/^\./, '');
      if (da !== db) return da.localeCompare(db);
      return a.name.localeCompare(b.name);
    });
    return { ok: true, cookies: mapped, currentSite: currentSiteHost() };
  });

  handle('cookies:set', async (payload) => {
    const data = payload && typeof payload === 'object' ? payload : {};
    const original = data.original ? normalizeCookie(data.original) : null;
    const validated = validateCookieInput(data.cookie || {});
    if (validated.error) return { ok: false, error: validated.error };
    const details = validated.cookie;
    const ses = session.defaultSession;
    // A leading dot means a domain cookie; otherwise host-only.
    if (!details.domain.startsWith('.')) details.hostOnly = true;
    // cookies.set() resolves without a boolean on modern Electron, so confirm by reading back.
    const confirmSet = async () => {
      try {
        const found = await ses.cookies.get({ url: details.url, name: details.name });
        return Array.isArray(found) && found.length > 0;
      } catch (_) { return false; }
    };
    if (original) {
      let oldUrl;
      try { oldUrl = cookieToUrl(original); } catch (err) { return { ok: false, error: err.message }; }
      try { await ses.cookies.remove(oldUrl, original.name); } catch (_) {}
      try {
        await ses.cookies.set(details);
        if (!(await confirmSet())) {
          try { await ses.cookies.set({ ...original, url: oldUrl, expirationDate: original.session ? undefined : original.expirationDate || undefined }); } catch (_) {}
          return { ok: false, error: '浏览器拒绝了该 Cookie（请检查域名、前缀与 SameSite 规则）' };
        }
      } catch (err) {
        try { await ses.cookies.set({ ...original, url: oldUrl, expirationDate: original.session ? undefined : original.expirationDate || undefined }); } catch (_) {}
        return { ok: false, error: `保存失败：${err.message}` };
      }
    } else {
      try {
        await ses.cookies.set(details);
        if (!(await confirmSet())) return { ok: false, error: '浏览器拒绝了该 Cookie（请检查域名、前缀与 SameSite 规则）' };
      } catch (err) {
        return { ok: false, error: `保存失败：${err.message}` };
      }
    }
    broadcast('cookies:changed', { at: Date.now() });
    return { ok: true };
  });

  handle('cookies:remove', async (cookie) => {
    try {
      const c = normalizeCookie(cookie);
      await session.defaultSession.cookies.remove(cookieToUrl(c), c.name);
      broadcast('cookies:changed', { at: Date.now() });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  handle('cookies:clear', async () => {
    await session.defaultSession.clearStorageData({ storages: ['cookies'] });
    broadcast('cookies:changed', { at: Date.now() });
    return { ok: true };
  });

  handle('cookies:clearSite', async (site) => {
    const target = String(site || '').trim().toLowerCase();
    if (!target) return { ok: false, error: '当前页面没有可清理的站点' };
    const ses = session.defaultSession;
    const all = await ses.cookies.get({});
    let removed = 0;
    for (const c of all) {
      const domain = String(c.domain || '').replace(/^\./, '').toLowerCase();
      if (domain === target || domain.endsWith(`.${target}`)) {
        try { await ses.cookies.remove(cookieToUrl(c), c.name); removed += 1; } catch (_) {}
      }
    }
    broadcast('cookies:changed', { at: Date.now() });
    return { ok: true, removed };
  });

  handle('privacy:clear', async (what) => {
    const ses = session.defaultSession;
    if (what === 'history') {
      const cleared = vault ? vault.clear() : 0;
      return { ok: true, cleared };
    }
    if (what === 'cookies') {
      await ses.clearStorageData({ storages: ['cookies'] });
      broadcast('cookies:changed', { at: Date.now() });
      return { ok: true };
    }
    if (what === 'storage') {
      await ses.clearCache();
      await ses.clearStorageData({ storages: ['localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'shadercache', 'websql', 'filesystem'] });
      broadcast('cookies:changed', { at: Date.now() });
      return { ok: true };
    }
    return { ok: false, error: '未知的清理类型' };
  });

  handle('window:action', async (action) => {
    if (!win || win.isDestroyed()) return { ok: false };
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') { if (win.isMaximized()) win.unmaximize(); else win.maximize(); }
    else if (action === 'close') win.close();
    else return { ok: false, error: '未知的窗口操作' };
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------
async function createWindow(startupUrl) {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1080, minHeight: 700,
    show: false, frame: false, backgroundColor: '#0B0F14', title: APP_NAME,
    icon: fs.existsSync(ICON_FILE) ? ICON_FILE : undefined,
    webPreferences: {
      preload: UI_PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false,
      spellcheck: false, devTools: IS_DEV, backgroundThrottling: false
    }
  });
  try { win.setMenuBarVisibility(false); } catch (_) {}

  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('before-input-event', (event, input) => handleShortcut(event, input, tabs.get(activeTabId)));

  win.on('resize', () => layoutViews());
  win.on('maximize', () => { layoutViews(); notifyState(); });
  win.on('unmaximize', () => { layoutViews(); notifyState(); });
  win.on('enter-full-screen', () => { layoutViews(); notifyState(); });
  win.on('leave-full-screen', () => { layoutViews(); notifyState(); });
  win.on('closed', () => { win = null; });

  win.webContents.on('did-finish-load', () => { uiLoaded = true; });
  // In case the page was already loaded from cache.
  win.webContents.once('dom-ready', () => { uiLoaded = true; });

  await win.loadFile(UI_FILE);
  uiLoaded = true;
  if (!win.isVisible()) win.show();
  if (process.env.VEIL_MAXIMIZE === '1') win.maximize();

  if (startupUrl && isAllowedUrl(startupUrl)) await createTab(startupUrl, { newtab: false });
  else await createTab(null, { newtab: true });
  layoutViews();
  notifyState();
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (event, argv) => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    const urlArg = (argv || []).find((a) => isAllowedUrl(a));
    if (urlArg) createTab(urlArg, { newtab: false }).catch(() => {});
  });

  app.whenReady().then(async () => {
    try { Menu.setApplicationMenu(null); } catch (_) {}
    vault = new HistoryVault(DATA_DIR, { onChange: handleVaultChange });
    network = new NetworkController({
      getNetwork: () => store.config.network,
      onStatus: (status) => {
        netStatus = status;
        broadcast('net:status', status);
        refreshAllNewTabs();
      }
    });
    await network.start();
    netStatus = null;
    network.refreshStatus();
    await setupSessionPrivacy();
    registerIpc();
    const startupUrl = (process.argv || []).find((a) => isAllowedUrl(a));
    await createWindow(startupUrl);
  }).catch((err) => {
    console.error('[veil] startup failed:', err);
    app.quit();
  });

  app.on('before-quit', (event) => {
    if (cleanupDone || !store) { quitting = true; return; }
    const privacy = store.config.privacy;
    if (!privacy.clearHistoryOnExit && !privacy.clearCookiesOnExit) { quitting = true; return; }
    event.preventDefault();
    if (cleanupStarted) return;
    cleanupStarted = true;
    (async () => {
      try {
        if (privacy.clearHistoryOnExit && vault) vault.clear();
        if (privacy.clearCookiesOnExit) {
          try { await session.defaultSession.clearStorageData({ storages: ['cookies'] }); } catch (_) {}
        }
      } catch (_) {}
      cleanupDone = true;
      quitting = true;
      app.quit();
    })();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('will-quit', () => {
    if (network) network.stop().catch(() => {});
  });
}
