'use strict';

/* ==========================================================================
   Veil Browser — Chrome + Privacy Console renderer
   Runs in a sandboxed, context-isolated window. All privileged work happens
   in the main process behind the narrow `window.veil` bridge.
   ========================================================================== */

const bridge = window.veil;
const $ = (id) => document.getElementById(id);

const ICON = {
  globe: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.3"/><path d="M3.7 12h16.6M12 3.7c2.4 2.7 2.4 13.9 0 16.6M12 3.7c-2.4 2.7-2.4 13.9 0 16.6"/></svg>',
  veil: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 3 19 5.7v5.5c0 4.5-2.8 7.8-7 9.5-4.2-1.7-7-5-7-9.5V5.7L12 3Z"/><path d="M8.9 11.8c1.1-1.5 2.2-2.2 3.1-2.2s2 .7 3.1 2.2c-1.1 1.5-2.2 2.2-3.1 2.2s-2-.7-3.1-2.2Z" stroke-width="1.5"/><path d="m8.4 15.8 7.2-7.2" stroke-width="1.6" stroke-linecap="round"/></svg>',
  alert: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.2 21 19.5H3L12 4.2Z"/><path d="M12 9.5v4.3"/><circle cx="12" cy="16.6" r=".8" fill="currentColor" stroke="none"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="9.5" rx="2.2"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5"/><circle cx="12" cy="15.2" r="1.1" fill="currentColor" stroke="none"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="8.4"/><path d="M12 11v5"/><circle cx="12" cy="7.9" r=".9" fill="currentColor" stroke="none"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.6 15.6 4.2 4.2"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19.5 5.4 15 16.2 4.2a1.7 1.7 0 0 1 2.4 0l1.2 1.2a1.7 1.7 0 0 1 0 2.4L9 18.6l-4.5.9Z"/><path d="m14.8 5.6 3.6 3.6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.8 7.2h14.4M9.4 7.2V5.4c0-.6.5-1.1 1.1-1.1h3c.6 0 1.1.5 1.1 1.1v1.8M6.8 7.2l.8 11.4c.1.8.7 1.4 1.5 1.4h5.8c.8 0 1.4-.6 1.5-1.4l.8-11.4"/><path d="M10.3 10.8v5.4M13.7 10.8v5.4"/></svg>',
  shieldCheck: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="M12 3.2 19 5.8v5.4c0 4.4-2.8 7.7-7 9.4-4.2-1.7-7-5-7-9.4V5.8L12 3.2Z"/><path d="m8.9 11.9 2.1 2.1 4.1-4.3"/></svg>',
  shieldOff: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="M12 3.2 19 5.8v5.4c0 4.4-2.8 7.7-7 9.4-4.2-1.7-7-5-7-9.4V5.8L12 3.2Z"/><path d="m9.4 9.4 5.2 5.2M14.6 9.4l-5.2 5.2"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.4"/><path d="M12 7.2v5l3.3 2"/></svg>',
  clockOffset: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.4"/><path d="M12 7.8V12h4"/><path d="M4.5 4.8 7 7.2M19.5 4.8 17 7.2"/></svg>',
  type: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5.3 6.2V5h13.4v1.2M12 5v13.8M9 18.8h6"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 8h9.3M17.3 8H20M4 16h2.7M10.7 16H20"/><circle cx="15.3" cy="8" r="2"/><circle cx="8.7" cy="16" r="2"/></svg>',
  language: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 6h8.4M8.4 4.2V6M10.9 6c-.6 3.6-2.8 6.6-6.2 8.7M6.5 8.8c1 2 2.4 3.7 4.2 5"/><path d="m12.8 19 3.7-8.8L20.2 19M14.1 16h4.8"/></svg>',
  route: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18h5.3a3.5 3.5 0 0 0 0-7h-3a3.5 3.5 0 0 1 0-7h5.3"/></svg>',
  warning: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.2 21 19.5H3L12 4.2Z"/><path d="M12 9.5v4.3"/><circle cx="12" cy="16.6" r=".8" fill="currentColor" stroke="none"/></svg>',
  emptyHistory: '<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="16"/><path d="M24 15v9l5.5 3.5"/><path d="M9 9l30 30" stroke-width="2"/></svg>',
  emptyCookie: '<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M38 24.6A14.8 14.8 0 1 1 23.4 10a6.1 6.1 0 0 0 8.6 8.6 6.1 6.1 0 0 0 6 6Z"/><circle cx="18" cy="26" r="1.3" fill="currentColor" stroke="none"/><circle cx="24" cy="32" r="1.3" fill="currentColor" stroke="none"/><circle cx="28" cy="22" r="1.3" fill="currentColor" stroke="none"/></svg>'
};

/* --------------------------------------------------------------------------
   Constants & state
   -------------------------------------------------------------------------- */
const CN_TZ = new Set(['Asia/Shanghai', 'Asia/Urumqi', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin', 'Asia/Kashgar']);
const GREATER_CN_TZ = new Set(['Asia/Hong_Kong', 'Asia/Macau', 'Asia/Taipei']);
const SECTIONS = ['overview', 'fingerprint', 'network', 'history', 'cookies', 'settings'];
const GAUGE_CIRC = 2 * Math.PI * 50;

const PRIVACY_SWITCHES = {
  'privacy-record-history': 'recordHistory',
  'privacy-block-third': 'blockThirdPartyCookies',
  'privacy-clear-cookies': 'clearCookiesOnExit',
  'privacy-clear-history': 'clearHistoryOnExit',
  'privacy-send-gpc': 'sendGpc',
  'privacy-trim-referrer': 'trimReferrer'
};

let boot = null;
let config = null;
let state = null;
let netStatus = null;
let activeSection = 'overview';
let panelWasOpen = false;
let pendingState = null;

let fpDraft = null;
let fpDirty = false;
let fpSaving = false;

let dnsModeDraft = 'smart';
let proxyModeDraft = 'direct';
let netDnsDirty = false;
let netProxyDirty = false;

let historyEntries = [];
let historyLoaded = false;
let historyQuery = '';
let historyLimit = 70;

let cookieEntries = [];
let cookieLoaded = false;
let cookieQuery = '';
let cookieCurrentSite = '';
let cookieEditing = null;
let cookieSaving = false;
let cookiesReloadTimer = null;

let confirmResolver = null;
let privacyBusy = false;
let toastTimer = null;
let addressFocused = false;
let currentDisplayUrl = '';
let lastActiveSite = '';

/* --------------------------------------------------------------------------
   Small utilities
   -------------------------------------------------------------------------- */
function clone(value) { return JSON.parse(JSON.stringify(value)); }

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function pad2(n) { return String(n).padStart(2, '0'); }

function fmtUtc(eastMinutes) {
  const sign = eastMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(eastMinutes);
  return `UTC${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

function offsetEastMinutes(tz, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(date);
    const name = (parts.find((p) => p.type === 'timeZoneName') || {}).value || 'GMT';
    const m = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(name);
    if (!m) return 0;
    const mins = parseInt(m[2], 10) * 60 + parseInt(m[3] || '0', 10);
    return m[1] === '+' ? mins : -mins;
  } catch (_) {
    return 0;
  }
}

function defaultLanguagesFor(code) {
  const base = String(code).split('-')[0].toLowerCase();
  const list = [code];
  if (base !== String(code).toLowerCase()) list.push(base);
  if (!list.some((x) => x.toLowerCase() === 'en') && base !== 'en') list.push('en');
  return list;
}

function zoneInfo(tz) {
  const groups = boot ? boot.timezones : [];
  for (const group of groups) {
    for (const item of group.zones) {
      if (item[0] === tz) {
        const pieces = String(item[1]).split(' · ');
        return { city: pieces[0] || tz, region: pieces.slice(1).join(' · ') || '', risk: item[2] || '' };
      }
    }
  }
  return { city: tz, region: '', risk: '' };
}

function platformLetter(platform) {
  return platform === 'macos' ? 'M' : platform === 'windows' ? 'W' : 'L';
}

function platformLabel(platform) {
  return platform === 'macos' ? 'macOS' : platform === 'windows' ? 'Windows' : 'Linux';
}

function formatLocalDateTime(tsSeconds) {
  const d = new Date(tsSeconds * 1000);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function toLocalInputValue(tsSeconds) {
  const d = new Date(tsSeconds * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatHost(url) {
  try { return new URL(url).host; } catch (_) { return url; }
}

function hostnameOf(url) {
  try { return new URL(url).hostname; } catch (_) { return ''; }
}

/* --------------------------------------------------------------------------
   Score estimator — mirrors the six local signals on ippure.com/claude
   -------------------------------------------------------------------------- */
function estimateScore(fp) {
  const now = new Date();
  const sysTz = (boot && boot.meta.systemTimezone) || 'UTC';
  const tz = fp.timezoneEnabled ? fp.timezone : sysTz;

  let tzScore = 0;
  if (CN_TZ.has(tz)) tzScore = 1;
  else if (GREATER_CN_TZ.has(tz)) tzScore = 0.6;

  const rawLangs = fp.languageEnabled ? fp.languages : [navigator.language || 'en-US'];
  const langs = (rawLangs || []).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  const primary = langs[0] || '';
  const isHans = (u) => u.startsWith('zh-cn') || u.includes('hans') || u === 'zh';
  const isHant = (u) => u.startsWith('zh-tw') || u.startsWith('zh-hk') || u.startsWith('zh-mo') || u.includes('hant');
  let langScore = 0;
  if (isHans(primary)) langScore = 1;
  else if (isHant(primary)) langScore = 0.5;
  else if (langs.some(isHans)) langScore = 0.7;
  else if (langs.some((u) => u.startsWith('zh'))) langScore = 0.4;

  const fontsScore = fp.fontsEnabled ? 0 : 1;
  const loc = String(fp.localeEnabled ? fp.locale : (navigator.language || 'en-US')).toLowerCase();
  let intlScore = 0;
  if (loc === 'zh' || loc.startsWith('zh-cn') || loc.includes('hans')) intlScore = 1;
  else if (loc.startsWith('zh')) intlScore = 0.5;

  let offset;
  if (fp.offsetEnabled) offset = -offsetEastMinutes(fp.timezone, now);
  else if (fp.timezoneEnabled) offset = -offsetEastMinutes(tz, now);
  else offset = typeof fp._systemOffset === 'number' ? fp._systemOffset : now.getTimezoneOffset();
  const offsetScore = offset === 480 ? 0.7 : 0;

  const emojiScore = fp.platform === 'macos' ? 0.25 : fp.platform === 'windows' ? 0.4 : 0.5;
  const c = {
    timezone: Math.round(tzScore * 30),
    language: Math.round(langScore * 24),
    fonts: Math.round(fontsScore * 20),
    intl: Math.round(intlScore * 10),
    offset: Math.round(offsetScore * 8),
    emoji: Math.round(emojiScore * 8)
  };
  const total = c.timezone + c.language + c.fonts + c.intl + c.offset + c.emoji;
  const band = total <= 30 ? 'low' : total <= 60 ? 'medium' : 'high';
  const effectiveOffset = fp.offsetEnabled ? -offsetEastMinutes(fp.timezone, now)
    : fp.timezoneEnabled ? -offsetEastMinutes(tz, now) : now.getTimezoneOffset();
  return { total, band, contributions: c, effectiveOffset, effectiveTz: tz, effectiveLocale: fp.localeEnabled ? fp.locale : (navigator.language || 'en-US') };
}

function activeProtectionCount(fp) {
  let count = 0;
  if (fp.webrtcMode !== 'off') count += 1;
  if (config.network.dnsMode !== 'system') count += 1;
  if (fp.timezoneEnabled) count += 1;
  if (fp.languageEnabled) count += 1;
  if (fp.fontsEnabled) count += 1;
  if (fp.localeEnabled) count += 1;
  if (fp.offsetEnabled) count += 1;
  return count;
}

/* --------------------------------------------------------------------------
   Toast
   -------------------------------------------------------------------------- */
function showToast(message, tone = 'info') {
  const node = $('toast');
  if (!node) return;
  if (toastTimer) clearTimeout(toastTimer);
  node.textContent = message;
  node.className = `toast ${tone || 'info'}`;
  // Force reflow so repeated toasts animate reliably.
  void node.offsetWidth;
  node.classList.add('show');
  toastTimer = setTimeout(() => {
    node.classList.remove('show');
    toastTimer = null;
  }, 2900);
}

/* --------------------------------------------------------------------------
   Chrome rendering & interactions
   -------------------------------------------------------------------------- */
const tabsEl = $('tabs');
const addressInput = $('address-input');

function tabIcon(tab) {
  if (tab.isNewTab) return ICON.veil;
  if (tab.showingError) return ICON.alert;
  return ICON.globe;
}

function renderTabs(next) {
  const prevScroll = tabsEl.scrollLeft;
  tabsEl.innerHTML = '';
  for (const tab of next.tabs) {
    const node = el('div', 'tab' + (tab.id === next.activeTabId ? ' active' : '') + (tab.isNewTab ? ' is-new' : '') + (tab.showingError ? ' is-error' : '') + (tab.isLoading ? ' is-loading' : ''));
    node.dataset.id = tab.id;
    node.setAttribute('role', 'tab');
    node.setAttribute('aria-selected', tab.id === next.activeTabId ? 'true' : 'false');
    node.title = tab.isNewTab ? '新标签页' : `${tab.title}${tab.url ? ` — ${tab.url}` : ''}`;
    const icon = el('span', 'tab-icon');
    icon.innerHTML = tabIcon(tab);
    const spinner = el('span', 'tab-spinner');
    const title = el('span', 'tab-title', tab.isNewTab ? '新标签页' : (tab.title || '未命名页面'));
    const close = el('button', 'tab-close');
    close.type = 'button';
    close.title = '关闭标签页';
    close.setAttribute('aria-label', '关闭标签页');
    close.innerHTML = ICON.close;
    node.append(icon, spinner, title, close);
    tabsEl.append(node);
  }
  tabsEl.scrollLeft = prevScroll;
  const activeNode = tabsEl.querySelector('.tab.active');
  if (activeNode) {
    const left = activeNode.offsetLeft;
    const right = left + activeNode.offsetWidth;
    if (left < tabsEl.scrollLeft) tabsEl.scrollLeft = Math.max(0, left - 18);
    else if (right > tabsEl.scrollLeft + tabsEl.clientWidth) tabsEl.scrollLeft = right - tabsEl.clientWidth + 18;
  }
}

function renderOmnibox(nav) {
  const display = nav.isNewTab ? '' : (nav.url || '');
  currentDisplayUrl = display;
  if (!addressFocused) addressInput.value = display;
  addressInput.placeholder = nav.showingError ? '无法访问此页面' : '搜索或输入网址';
  const leading = $('omni-leading');
  const badge = $('omni-badge');
  leading.className = 'omni-leading';
  badge.className = 'omni-badge';
  if (nav.isNewTab) {
    leading.classList.add('search');
    leading.innerHTML = ICON.veil;
    badge.textContent = '';
  } else if (nav.showingError) {
    leading.classList.add('insecure');
    leading.innerHTML = ICON.alert;
    badge.textContent = '加载失败';
    badge.classList.add('warn');
  } else if (nav.secure) {
    leading.classList.add('secure');
    leading.innerHTML = ICON.lock;
    badge.textContent = 'HTTPS';
  } else {
    leading.classList.add('insecure');
    leading.innerHTML = ICON.info;
    badge.textContent = '不安全';
    badge.classList.add('warn');
  }
  const back = $('btn-back');
  const forward = $('btn-forward');
  back.disabled = !nav.canGoBack || nav.isNewTab;
  forward.disabled = !nav.canGoForward || nav.isNewTab;
  $('icon-reload').style.display = nav.isLoading ? 'none' : '';
  $('icon-stop').style.display = nav.isLoading ? '' : 'none';
  $('btn-reload').title = nav.isLoading ? '停止加载' : '刷新 (Ctrl+R)';
  $('loading-bar').classList.toggle('active', !!nav.isLoading);
  $('omni-leading').title = nav.isNewTab ? '' : (nav.secure ? '连接已加密' : '连接未加密');
}

function renderWindowControls(next) {
  $('win-max').title = next.maximized ? '还原' : '最大化';
  $('win-max').setAttribute('aria-label', next.maximized ? '还原' : '最大化');
  $('win-max').innerHTML = next.maximized
    ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="4.5" y="7.5" width="11" height="11" rx="1.8"/><path d="M8.5 7.5v-2a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-2"/></svg>'
    : '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>';
  $('win-close').title = '关闭';
}

function applyState(next, initial = false) {
  if (!next) return;
  const prev = state;
  state = next;
  const opening = next.panelOpen && !panelWasOpen;
  const closing = !next.panelOpen && panelWasOpen;

  if (opening) {
    fpDraft = clone(config.fingerprint);
    fpDirty = false;
    resetNetDraftsFromConfig();
  }
  if (closing) {
    fpDraft = clone(config.fingerprint);
    fpDirty = false;
    resetNetDraftsFromConfig();
    closeCookieModal();
    closeBackupModal();
  }

  $('app').classList.toggle('panel-open', !!next.panelOpen);
  $('btn-shield').classList.toggle('is-open', !!next.panelOpen);
  if (next.panelOpen) {
    if (opening || initial || next.panelSection !== activeSection) showSection(next.panelSection || 'overview');
  } else if (initial) {
    showSection('overview', { silent: true });
  }
  panelWasOpen = !!next.panelOpen;

  renderTabs(next);
  renderOmnibox(next.nav || { url: '', isNewTab: true, isLoading: false, canGoBack: false, canGoForward: false, secure: false });
  renderWindowControls(next);

  const site = next.nav && !next.nav.isNewTab ? hostnameOf(next.nav.url) : '';
  if (next.panelOpen && activeSection === 'cookies' && site !== lastActiveSite) {
    lastActiveSite = site;
    scheduleLoadCookies(120);
  }
  if (prev && next.activeTabId !== prev.activeTabId && next.panelOpen && activeSection === 'cookies') {
    scheduleLoadCookies(160);
  }
}

function bindChromeEvents() {
  tabsEl.addEventListener('click', (event) => {
    const tabNode = event.target.closest('.tab');
    if (!tabNode) return;
    if (event.target.closest('.tab-close')) bridge.tab('close', { tabId: tabNode.dataset.id });
    else bridge.tab('activate', { tabId: tabNode.dataset.id });
  });
  tabsEl.addEventListener('auxclick', (event) => {
    if (event.button !== 1) return;
    const tabNode = event.target.closest('.tab');
    if (tabNode) bridge.tab('close', { tabId: tabNode.dataset.id });
  });
  $('new-tab-btn').addEventListener('click', () => bridge.tab('new'));
  $('win-min').addEventListener('click', () => bridge.windowAction('minimize'));
  $('win-max').addEventListener('click', () => bridge.windowAction('maximize'));
  $('win-close').addEventListener('click', () => bridge.windowAction('close'));
  document.querySelector('.tabbar').addEventListener('dblclick', (event) => {
    if (event.target.closest('button, .tab, .window-controls')) return;
    bridge.windowAction('maximize');
  });

  $('btn-back').addEventListener('click', () => bridge.tab('back'));
  $('btn-forward').addEventListener('click', () => bridge.tab('forward'));
  $('btn-reload').addEventListener('click', () => {
    if (state && state.nav && state.nav.isLoading) bridge.tab('stop');
    else bridge.tab('reload');
  });
  $('btn-home').addEventListener('click', () => bridge.tab('home'));

  $('omnibox').addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = addressInput.value.trim();
    if (!value) return;
    addressFocused = false;
    addressInput.blur();
    const res = await bridge.tab('navigate', { input: value });
    if (res && res.ok === false) addressInput.value = currentDisplayUrl;
  });
  addressInput.addEventListener('focus', () => {
    addressFocused = true;
    requestAnimationFrame(() => addressInput.select());
  });
  addressInput.addEventListener('blur', () => {
    addressFocused = false;
    addressInput.value = currentDisplayUrl;
  });
  addressInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      addressInput.value = currentDisplayUrl;
      addressInput.blur();
    }
  });

  const togglePanel = () => {
    if (state && state.panelOpen) bridge.tab('close-panel');
    else bridge.tab('open-panel', { section: 'overview' });
  };
  $('btn-shield').addEventListener('click', togglePanel);
  $('btn-panel-toggle').addEventListener('click', () => {
    if (state && state.panelOpen) bridge.tab('close-panel');
    else bridge.tab('open-panel', { section: (state && state.panelSection) || 'overview' });
  });
  $('panel-close').addEventListener('click', () => bridge.tab('close-panel'));

  $('panel-tabs').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-section]');
    if (!btn) return;
    const section = btn.dataset.section;
    if (state && state.panelOpen && activeSection === section) return;
    bridge.tab('open-panel', { section });
  });
}

/* --------------------------------------------------------------------------
   Section switching
   -------------------------------------------------------------------------- */
function showSection(section, options = {}) {
  if (!SECTIONS.includes(section)) section = 'overview';
  activeSection = section;
  document.querySelectorAll('#panel-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.section === section));
  document.querySelectorAll('.section[data-section]').forEach((sec) => { sec.hidden = sec.dataset.section !== section; });
  $('fp-foot').hidden = section !== 'fingerprint';
  if (!options.silent) $('panel-body').scrollTop = 0;

  if (section === 'overview') {
    renderOverview();
  } else if (section === 'fingerprint') {
    if (!fpDirty) { fpDraft = clone(config.fingerprint); renderFpForm(); }
  } else if (section === 'network') {
    if (!netDnsDirty && !netProxyDirty) populateNetworkForm();
    renderDnsStatus(netStatus);
  } else if (section === 'history') {
    loadHistory();
  } else if (section === 'cookies') {
    loadCookies();
  } else if (section === 'settings') {
    syncPrivacyUI();
    renderAbout();
  }
}

/* --------------------------------------------------------------------------
   Overview
   -------------------------------------------------------------------------- */
function dnsRowInfo(status) {
  if (!status) return { sub: '等待首次解析 · 本机代理转发已就绪', stateText: '待验证', stateClass: 'muted' };
  if (status.upstream) return { sub: `${status.label} · 代理端远程解析`, stateText: '代理防泄漏', stateClass: 'good' };
  if (status.pending) return { sub: `${status.label || '等待首次解析'} · 首次访问时验证`, stateText: '待验证', stateClass: 'muted' };
  if (!status.healthy) return { sub: '严格 DoH 解析失败，请求已被阻断', stateText: '解析阻断', stateClass: 'bad' };
  if (status.secure && status.foreign) return { sub: `${status.label} · 加密解析`, stateText: 'DoH 防泄漏', stateClass: 'good' };
  if (status.secure && status.fallback) return { sub: `${status.label} · 境外 DoH 不可达`, stateText: '已降级', stateClass: 'warn' };
  if (status.secure && !status.foreign) return { sub: `${status.label} · 境内解析器`, stateText: '区域未防护', stateClass: 'warn' };
  return { sub: `${status.label || '系统 DNS'} · 明文解析`, stateText: '未防护', stateClass: 'warn' };
}

function webRtcRowInfo(fp) {
  if (fp.webrtcMode === 'block') return { sub: 'RTCPeerConnection 与媒体采集已禁用 · 零候选地址', stateText: '严格阻断', stateClass: 'good' };
  if (fp.webrtcMode === 'proxy') return { sub: '仅允许代理流量 · 禁止直连 UDP 与主机候选', stateText: '仅代理', stateClass: 'good' };
  return { sub: '浏览器默认行为，可能泄漏真实 IP', stateText: '未防护', stateClass: 'bad' };
}

function renderOverview() {
  if (!boot || !config) return;
  const fp = config.fingerprint;
  const persona = clone(fp);
  const score = estimateScore(fp);
  const enabled = activeProtectionCount(fp);
  const z = zoneInfo(fp.timezoneEnabled ? fp.timezone : boot.meta.systemTimezone);
  const tz = fp.timezoneEnabled ? fp.timezone : boot.meta.systemTimezone;
  const east = offsetEastMinutes(tz);
  const offset = score.effectiveOffset;
  const langText = fp.languageEnabled ? fp.languages.join(', ') : `跟随系统（${navigator.language || 'en-US'}）`;
  const locText = fp.localeEnabled ? fp.locale : `跟随系统（${score.effectiveLocale}）`;

  // Hero
  $('hero-sub').textContent = enabled === 7 ? '7 层防追踪伪装正在运行 · 历史记录本地加密' : `${enabled} / 7 层防护开启 · 存在可识别信号`;
  $('hero-persona-tag').textContent = `${platformLabel(fp.platform)} · ${z.city}${z.region ? ` · ${z.region}` : ''}`;
  $('hero-tz-tag').textContent = `${fmtUtc(east)} · ${fp.localeEnabled ? fp.locale : score.effectiveLocale}`;
  $('gauge-score').textContent = String(score.total);
  $('hero-gauge').dataset.band = score.band;
  $('gauge-ring').style.strokeDashoffset = String(GAUGE_CIRC * (1 - Math.min(100, score.total) / 100));

  // Shield / toolbar status
  $('shield-count').textContent = String(enabled);
  document.querySelector('.shield-text').textContent = enabled === 7 ? '防护运行中' : '部分防护关闭';
  $('tabbar-status-text').textContent = enabled === 7 ? '影子防护运行中' : `仅 ${enabled}/7 层防护开启`;
  $('tabbar-status').classList.toggle('warn', enabled !== 7);

  // Matrix
  const dnsRow = dnsRowInfo(netStatus);
  const webrtcRow = webRtcRowInfo(fp);
  const items = [
    {
      goto: 'fingerprint', tone: 'mint', icon: ICON.shieldCheck, title: 'WebRTC 泄露反制',
      sub: webrtcRow.sub, stateText: webrtcRow.stateText, stateClass: webrtcRow.stateClass
    },
    {
      goto: 'network', tone: 'sky', icon: ICON.route, title: 'DNS 区域泄露反制',
      sub: dnsRow.sub, stateText: dnsRow.stateText, stateClass: dnsRow.stateClass
    },
    {
      goto: 'fingerprint', tone: 'violet', icon: ICON.clock, title: '时区伪装',
      sub: fp.timezoneEnabled ? `${fp.timezone} · ${fmtUtc(east)}` : `跟随系统 · ${boot.meta.systemTimezone}`,
      stateText: fp.timezoneEnabled ? '已伪装' : '已关闭', stateClass: fp.timezoneEnabled ? 'good' : 'muted'
    },
    {
      goto: 'fingerprint', tone: 'rose', icon: ICON.language, title: '首选语言',
      sub: fp.languageEnabled ? fp.languages.join(', ') : '跟随浏览器原生语言',
      stateText: fp.languageEnabled ? '已伪装' : '已关闭', stateClass: fp.languageEnabled ? 'good' : 'muted'
    },
    {
      goto: 'fingerprint', tone: 'amber', icon: ICON.type, title: '已安装字体',
      sub: fp.fontsEnabled ? `${fp.fonts.length} 个声明字体 · Canvas 探针已中和` : '系统真实字体可被枚举',
      stateText: fp.fontsEnabled ? '已伪装' : '已关闭', stateClass: fp.fontsEnabled ? 'good' : 'warn'
    },
    {
      goto: 'fingerprint', tone: 'teal', icon: ICON.sliders, title: 'Intl 区域设置',
      sub: fp.localeEnabled ? `${fp.locale} · 日期与数字格式同步` : `跟随系统（${score.effectiveLocale}）`,
      stateText: fp.localeEnabled ? '已伪装' : '已关闭', stateClass: fp.localeEnabled ? 'good' : 'muted'
    },
    {
      goto: 'fingerprint', tone: 'lime', icon: ICON.clockOffset, title: 'getTimezoneOffset() 偏移',
      sub: `${offset >= 0 ? '+' : ''}${offset} 分钟 · ${fmtUtc(-offset)}${fp.offsetEnabled ? ' · 按夏令时逐日计算' : ' · 原生行为'}`,
      stateText: fp.offsetEnabled ? '已改写' : '未改写', stateClass: fp.offsetEnabled ? 'good' : 'muted'
    }
  ];
  const matrix = $('matrix');
  matrix.innerHTML = '';
  for (const item of items) {
    const row = el('div', 'matrix-row');
    row.dataset.goto = item.goto;
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    const ic = el('span', `matrix-ic tone-${item.tone}`);
    ic.innerHTML = item.icon;
    const copy = el('div', 'matrix-copy');
    copy.append(el('div', 'matrix-title', item.title), el('div', 'matrix-sub', item.sub));
    const st = el('div', `matrix-state ${item.stateClass}`);
    st.append(el('i'), el('span', null, item.stateText));
    row.append(ic, copy, st);
    matrix.append(row);
  }
  $('matrix-summary').textContent = `${enabled} / 7 已启用`;

  // Identity card
  const osBadge = $('identity-os');
  osBadge.textContent = platformLetter(fp.platform);
  osBadge.dataset.platform = fp.platform;
  $('identity-title').textContent = `${platformLabel(fp.platform)} · ${z.city}${z.region ? ` · ${z.region}` : ''}`;
  $('identity-sub').textContent = `Chrome ${boot.meta.chromeMajor} · ${fp.platform === 'macos' ? 'MacIntel' : fp.platform === 'windows' ? 'Win32' : 'Linux x86_64'} · ${score.effectiveLocale}`;
  const risk = $('identity-risk');
  risk.className = `risk-chip ${score.band}`;
  risk.textContent = score.band === 'low' ? `低风险 ${score.total}/100` : score.band === 'medium' ? `中等风险 ${score.total}/100` : `高风险 ${score.total}/100`;

  const chips = [
    ['时区', `${tz} · ${fmtUtc(east)}`],
    ['语言', fp.languageEnabled ? fp.languages.join(', ') : '系统默认'],
    ['Intl', locText],
    ['偏移', `${offset} 分钟`],
    ['字体', fp.fontsEnabled ? `${fp.fonts.length} 个声明` : '真实字体'],
    ['WebRTC', fp.webrtcMode === 'block' ? '严格阻断' : fp.webrtcMode === 'proxy' ? '仅代理' : '关闭'],
    ['DNS', netStatus ? (netStatus.pending ? '待验证' : netStatus.label) : '待验证']
  ];
  const chipsBox = $('identity-chips');
  chipsBox.innerHTML = '';
  for (const [label, value] of chips) {
    const chip = el('span', 'id-chip');
    const b = el('b', null, `${label} `);
    chip.append(b, document.createTextNode(value));
    chipsBox.append(chip);
  }
  // Keep hero locale preview text etc. in sync when config changed externally.
  const langPreview = $('lang-badge');
  if (langPreview) langPreview.textContent = fp.languages.join(', ');
}

function bindOverviewEvents() {
  $('matrix').addEventListener('click', (event) => {
    const row = event.target.closest('.matrix-row');
    if (row) bridge.tab('open-panel', { section: row.dataset.goto });
  });
  $('matrix').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const row = event.target.closest('.matrix-row');
    if (row) { event.preventDefault(); bridge.tab('open-panel', { section: row.dataset.goto }); }
  });
  document.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.closest('.matrix-row')) return;
      bridge.tab('open-panel', { section: btn.dataset.goto });
    });
  });
  const selfTest = (url) => { bridge.tab('new', { url }); bridge.tab('close-panel'); };
  $('btn-self-test').addEventListener('click', () => selfTest('https://ippure.com/claude'));
  $('btn-reload-persona').addEventListener('click', () => {
    bridge.tab('reload');
    showToast('正在按当前影子身份重新加载页面', 'info');
  });
  document.querySelectorAll('.quick-chip').forEach((chip) => {
    chip.addEventListener('click', () => selfTest(chip.dataset.url));
  });
}

/* --------------------------------------------------------------------------
   Fingerprint form
   -------------------------------------------------------------------------- */
function initSelectOptions() {
  const tzSel = $('fp-timezone');
  tzSel.innerHTML = '';
  for (const group of boot.timezones) {
    const og = document.createElement('optgroup');
    og.label = group.label;
    for (const [id, label, risk] of group.zones) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = `${label} · ${id}${risk === 'high' ? '  ⚠ 中国时区' : risk === 'medium' ? '  ⚠ 中高风险' : ''}`;
      og.append(opt);
    }
    tzSel.append(og);
  }
  for (const selId of ['fp-language', 'fp-locale']) {
    const sel = $(selId);
    sel.innerHTML = '';
    for (const lang of boot.languages) {
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = `${lang.label} — ${lang.code}`;
      sel.append(opt);
    }
  }
}

function normFp(fp) {
  return JSON.stringify({
    preset: fp.preset, platform: fp.platform, timezone: fp.timezone, timezoneEnabled: fp.timezoneEnabled,
    offsetEnabled: fp.offsetEnabled, language: fp.language, languages: fp.languages, languageEnabled: fp.languageEnabled,
    locale: fp.locale, localeEnabled: fp.localeEnabled, fontsEnabled: fp.fontsEnabled, fonts: fp.fonts,
    webrtcMode: fp.webrtcMode, webglEnabled: fp.webglEnabled, hwEnabled: fp.hwEnabled
  });
}

function updateFpDirty() {
  fpDirty = normFp(fpDraft) !== normFp(config.fingerprint);
  const label = $('fp-dirty-label');
  label.textContent = fpDirty ? '有未应用的更改' : '所有更改已保存';
  label.classList.toggle('dirty', fpDirty);
  const applyBtn = $('btn-fp-apply');
  applyBtn.disabled = !fpDirty || fpSaving;
  applyBtn.textContent = fpSaving ? '应用中…' : '应用更改';
  $('btn-fp-reset').disabled = !fpDirty || fpSaving;
}

function renderPresetGrid() {
  const grid = $('preset-grid');
  grid.innerHTML = '';
  for (const preset of boot.presets) {
    const tmp = clone(fpDraft);
    const applied = Object.assign({}, tmp, {
      platform: preset.platform, timezone: preset.timezone, language: preset.language,
      languages: preset.languages.slice(), locale: preset.locale
    });
    const score = estimateScore(applied).total;
    const card = el('button', 'preset-card' + (fpDraft.preset === preset.id ? ' active' : ''));
    card.type = 'button';
    card.dataset.preset = preset.id;
    const name = el('span', 'preset-name', preset.name);
    const tag = el('span', 'preset-tag', preset.tagline);
    const sc = el('span', 'preset-score', `${score} 分`);
    card.append(name, tag, sc);
    grid.append(card);
  }
}

function renderFontChips() {
  const box = $('font-chips');
  box.innerHTML = '';
  fpDraft.fonts.forEach((font, index) => {
    const chip = el('span', 'font-chip');
    chip.append(document.createTextNode(font));
    const btn = el('button', null, '×');
    btn.type = 'button';
    btn.title = `移除 ${font}`;
    btn.setAttribute('aria-label', `移除 ${font}`);
    btn.addEventListener('click', () => {
      fpDraft.fonts.splice(index, 1);
      fpDraft.preset = 'custom';
      renderPresetGrid();
      renderFontChips();
      updateFpDynamic();
    });
    chip.append(btn);
    box.append(chip);
  });
}

function localePreview(locale) {
  try {
    const now = new Date();
    const d = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    const n = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(1234.56);
    return `${d} · ${n}`;
  } catch (_) {
    return '—';
  }
}

function updatePresetHint() {
  const hint = $('preset-hint');
  const preset = boot.presets.find((p) => p.id === fpDraft.preset);
  if (preset) hint.textContent = `当前模板「${preset.name} · ${preset.tagline}」。模板只负责填入画像参数，WebRTC、字体与偏移开关仍可单独调整。`;
  else hint.textContent = '当前为自定义画像：逐项调整操作系统、时区、语言、Intl 区域或字体列表。';
}

function updateFpDynamic() {
  const fp = fpDraft;
  const east = offsetEastMinutes(fp.timezone);
  const offset = -east;

  $('fp-timezone').value = fp.timezone;
  $('fp-language').value = fp.language;
  $('fp-locale').value = fp.locale;
  $('fp-languages').value = fp.languages.join(', ');

  $('tz-badge').textContent = `${fmtUtc(east)} · ${zoneInfo(fp.timezone).city}`;
  $('tz-badge').title = fp.timezone;
  const offBadge = $('offset-badge');
  offBadge.textContent = `${offset} 分钟 · ${fmtUtc(east)}`;
  offBadge.classList.toggle('warn', offset === 480);

  $('lang-badge').textContent = fp.languages.length ? fp.languages.join(', ') : '—';
  $('locale-preview').textContent = localePreview(fp.locale);
  $('fonts-count').textContent = `${fp.fonts.length} 个字体`;

  const riskHint = $('tz-risk-hint');
  if (CN_TZ.has(fp.timezone)) {
    riskHint.hidden = false;
    riskHint.textContent = '该时区会被受测页面判定为中国时区（时区项 +30 分），并叠加 UTC+8 偏移风险，不建议用于降低评分。';
  } else if (GREATER_CN_TZ.has(fp.timezone)) {
    riskHint.hidden = false;
    riskHint.textContent = '该时区会被受测页面计为 0.6 的时区风险（+18 分）；当前偏移为 UTC+8 时还会额外计入偏移风险（+6 分）。';
  } else if (offset === 480) {
    riskHint.hidden = false;
    riskHint.textContent = '当前日期的时区偏移恰为 UTC+8（getTimezoneOffset() = 480），受测页面会额外计入偏移风险（+6 分）；建议更换时区或使用纽约等非 UTC+8 时区。';
  } else {
    riskHint.hidden = true;
    riskHint.textContent = '';
  }

  const pInfo = boot.platformInfo[fp.platform];
  const webglText = fp.platform === 'macos' ? 'Apple M2' : fp.platform === 'windows' ? 'Intel Iris Xe · ANGLE D3D11' : 'Mesa Intel UHD 620 · OpenGL';
  $('platform-hint').textContent = `${pInfo.detail} · User-Agent 与 Client Hints 将声明 ${pInfo.label}；WebGL 渲染器：${webglText}。`;

  document.querySelectorAll('#platform-seg button').forEach((btn) => btn.classList.toggle('active', btn.dataset.platform === fp.platform));
  document.querySelectorAll('#webrtc-options input[name="webrtcMode"]').forEach((input) => { input.checked = input.value === fp.webrtcMode; });

  const sw = {
    'fp-timezone-enabled': fp.timezoneEnabled,
    'fp-offset-enabled': fp.offsetEnabled,
    'fp-language-enabled': fp.languageEnabled,
    'fp-locale-enabled': fp.localeEnabled,
    'fp-fonts-enabled': fp.fontsEnabled,
    'fp-webgl-enabled': fp.webglEnabled,
    'fp-hw-enabled': fp.hwEnabled
  };
  for (const [id, value] of Object.entries(sw)) {
    const node = $(id);
    if (node) node.setAttribute('aria-checked', value ? 'true' : 'false');
  }
  updatePresetHint();
  updateFpDirty();
}

function renderFpForm() {
  if (!fpDraft) fpDraft = clone(config.fingerprint);
  renderPresetGrid();
  renderFontChips();
  updateFpDynamic();
}

function markFpCustom() {
  if (fpDraft.preset !== 'custom') {
    fpDraft.preset = 'custom';
    renderPresetGrid();
  }
}

function bindFingerprintEvents() {
  $('preset-grid').addEventListener('click', (event) => {
    const card = event.target.closest('.preset-card');
    if (!card) return;
    const presetId = card.dataset.preset;
    const preset = boot.presets.find((p) => p.id === presetId);
    if (!preset) return;
    fpDraft.preset = preset.id;
    fpDraft.platform = preset.platform;
    fpDraft.timezone = preset.timezone;
    fpDraft.language = preset.language;
    fpDraft.languages = preset.languages.slice();
    fpDraft.locale = preset.locale;
    fpDraft.fonts = boot.platformFonts[preset.platform].slice();
    renderFpForm();
  });

  $('platform-seg').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-platform]');
    if (!btn) return;
    const platform = btn.dataset.platform;
    if (fpDraft.platform === platform) return;
    fpDraft.platform = platform;
    fpDraft.fonts = boot.platformFonts[platform].slice();
    markFpCustom();
    renderFpForm();
  });

  $('fp-timezone').addEventListener('change', (event) => {
    fpDraft.timezone = event.target.value;
    markFpCustom();
    updateFpDynamic();
  });
  $('fp-timezone-enabled').addEventListener('click', () => { fpDraft.timezoneEnabled = !fpDraft.timezoneEnabled; updateFpDynamic(); });
  $('fp-offset-enabled').addEventListener('click', () => { fpDraft.offsetEnabled = !fpDraft.offsetEnabled; updateFpDynamic(); });
  $('fp-language').addEventListener('change', (event) => {
    fpDraft.language = event.target.value;
    fpDraft.languages = defaultLanguagesFor(fpDraft.language);
    markFpCustom();
    updateFpDynamic();
  });
  $('fp-languages').addEventListener('input', (event) => {
    const raw = event.target.value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 10);
    fpDraft.languages = raw;
    markFpCustom();
    $('lang-badge').textContent = raw.length ? raw.join(', ') : '—';
    updateFpDirty();
  });
  $('fp-languages').addEventListener('blur', () => {
    if (!fpDraft.languages.length) {
      fpDraft.languages = defaultLanguagesFor(fpDraft.language);
      $('lang-badge').textContent = fpDraft.languages.join(', ');
    }
    $('fp-languages').value = fpDraft.languages.join(', ');
    updateFpDirty();
  });
  $('fp-language-enabled').addEventListener('click', () => { fpDraft.languageEnabled = !fpDraft.languageEnabled; updateFpDynamic(); });
  $('fp-locale').addEventListener('change', (event) => {
    fpDraft.locale = event.target.value;
    markFpCustom();
    updateFpDynamic();
  });
  $('fp-locale-enabled').addEventListener('click', () => { fpDraft.localeEnabled = !fpDraft.localeEnabled; updateFpDynamic(); });
  $('fp-fonts-enabled').addEventListener('click', () => { fpDraft.fontsEnabled = !fpDraft.fontsEnabled; updateFpDynamic(); });
  $('fp-webgl-enabled').addEventListener('click', () => { fpDraft.webglEnabled = !fpDraft.webglEnabled; updateFpDynamic(); });
  $('fp-hw-enabled').addEventListener('click', () => { fpDraft.hwEnabled = !fpDraft.hwEnabled; updateFpDynamic(); });

  const addFont = () => {
    const input = $('font-add-input');
    const name = input.value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 64);
    if (!name) return;
    if (fpDraft.fonts.length >= 40) { showToast('最多声明 40 个字体', 'warn'); return; }
    if (fpDraft.fonts.some((f) => f.toLowerCase() === name.toLowerCase())) { showToast('该字体已在声明列表中', 'info'); input.value = ''; return; }
    fpDraft.fonts.push(name);
    fpDraft.preset = 'custom';
    input.value = '';
    renderPresetGrid();
    renderFontChips();
    updateFpDynamic();
  };
  $('font-add-btn').addEventListener('click', addFont);
  $('font-add-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); addFont(); }
  });

  $('webrtc-options').addEventListener('change', (event) => {
    const input = event.target.closest('input[name="webrtcMode"]');
    if (!input) return;
    fpDraft.webrtcMode = input.value;
    updateFpDirty();
  });

  $('btn-fp-reset').addEventListener('click', () => {
    if (fpSaving) return;
    fpDraft = clone(config.fingerprint);
    renderFpForm();
  });

  $('btn-fp-apply').addEventListener('click', async () => {
    if (!fpDirty || fpSaving) return;
    fpSaving = true;
    updateFpDirty();
    try {
      const res = await bridge.saveFingerprint(clone(fpDraft));
      if (res && res.ok) {
        config.fingerprint = res.fingerprint;
        fpDraft = clone(res.fingerprint);
        fpSaving = false;
        renderFpForm();
        renderOverview();
      } else {
        fpSaving = false;
        updateFpDirty();
        showToast((res && res.error) || '保存指纹配置失败', 'error');
      }
    } catch (err) {
      fpSaving = false;
      updateFpDirty();
      showToast('保存指纹配置失败', 'error');
    }
  });
}

/* --------------------------------------------------------------------------
   Network form & status
   -------------------------------------------------------------------------- */
function resetNetDraftsFromConfig() {
  dnsModeDraft = config.network.dnsMode;
  proxyModeDraft = config.network.proxyMode;
  netDnsDirty = false;
  netProxyDirty = false;
}

function updateDnsFormState() {
  const provider = $('net-doh-provider').value;
  $('net-doh-custom').hidden = provider !== 'custom';
  const disabled = dnsModeDraft === 'system';
  $('net-doh-provider').disabled = disabled;
  $('net-doh-custom').disabled = disabled;
  document.querySelectorAll('#dns-mode-group input[name="dnsMode"]').forEach((input) => { input.checked = input.value === dnsModeDraft; });
  const hint = $('dns-provider-hint');
  if (disabled) {
    hint.textContent = '系统 DNS 模式下不启用 DoH，域名由操作系统解析器处理，可能暴露给本地网络或运营商。';
  } else if (provider === 'custom') {
    hint.textContent = '使用自定义 RFC 8484 DoH 端点（必须为 HTTPS）；智能模式下不可达时会自动降级。';
  } else if (provider === 'alidns') {
    hint.textContent = 'AliDNS 为境内加密解析器：可防明文劫持，但无法防止 DNS 区域归属泄漏。';
  } else if (provider === 'auto') {
    hint.textContent = '自动模式会并发测速 Cloudflare / Google / Quad9，并优先采用最快响应的境外解析器；解析结果带 TTL 缓存。';
  } else {
    hint.textContent = '固定使用所选境外 DoH 解析器；智能模式在不可达时自动降级，严格模式则直接阻断请求。';
  }
}

function updateProxyFormState() {
  document.querySelectorAll('#proxy-mode-seg button').forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === proxyModeDraft));
  const grid = $('proxy-fields');
  grid.classList.toggle('is-direct', proxyModeDraft === 'direct');
  for (const id of ['net-proxy-host', 'net-proxy-port', 'net-proxy-user', 'net-proxy-pass']) $(id).disabled = proxyModeDraft === 'direct';
  const hint = $('proxy-hint');
  if (proxyModeDraft === 'direct') hint.textContent = '当前直连：目标域名由本机 DoH 解析，出口 IP 为你当前的网络。';
  else if (proxyModeDraft === 'socks5') hint.textContent = 'SOCKS5 代理支持远程域名解析：目标主机名交由代理解析，本机不发起目标 DNS 查询。建议填写与影子身份同地区的代理出口。';
  else hint.textContent = 'HTTP 代理通过 CONNECT 隧道转发 HTTPS 请求，并在代理端解析目标域名；认证信息仅在本机代理与上游之间使用。';
}

function populateNetworkForm() {
  if (!config) return;
  const n = config.network;
  resetNetDraftsFromConfig();
  $('net-doh-provider').value = n.dohProvider || 'auto';
  $('net-doh-custom').value = n.dohCustom || '';
  $('net-proxy-host').value = n.proxyHost || '';
  $('net-proxy-port').value = n.proxyPort ? String(n.proxyPort) : '';
  $('net-proxy-user').value = n.proxyUser || '';
  $('net-proxy-pass').value = n.proxyPass || '';
  $('btn-save-dns').textContent = '保存 DNS 设置';
  $('btn-save-proxy').textContent = '保存代理设置';
  updateDnsFormState();
  updateProxyFormState();
}

function renderDnsStatus(status) {
  if (status) netStatus = status;
  const s = netStatus;
  const card = $('dns-status-card');
  const icon = $('dns-status-icon');
  const label = $('dns-status-label');
  const msg = $('dns-status-message');
  const pill = $('dns-status-pill');
  let cls = 'pending', iconName = 'shieldCheck', head = '等待首次解析', tag = '待验证', text = '首次访问网站时，本机代理会自动验证 DoH 解析器可用性并更新状态。';
  if (!s) {
    // defaults above
  } else if (s.upstream) {
    cls = 'good'; iconName = 'route'; head = `上游代理远程解析 · ${s.label}`; tag = '代理防泄漏'; text = s.message;
  } else if (s.pending) {
    cls = 'pending'; iconName = 'shieldCheck'; head = '等待首次解析'; tag = '待验证'; text = s.message;
  } else if (!s.healthy) {
    cls = 'bad'; iconName = 'shieldOff'; head = 'DoH 解析不可用'; tag = '已阻断'; text = `${s.message}。请切换 DNS 模式、更换解析器，或检查网络连接。`;
  } else if (s.secure && s.foreign) {
    cls = 'good'; iconName = 'shieldCheck'; head = `DoH 防泄漏运行中 · ${s.label}`; tag = '安全'; text = s.message;
  } else if (s.secure && s.fallback) {
    cls = 'warn'; iconName = 'warning'; head = `已降级 · ${s.label}`; tag = '降级'; text = s.message;
  } else if (s.secure && !s.foreign) {
    cls = 'warn'; iconName = 'warning'; head = `境内加密 DNS · ${s.label}`; tag = '区域未防护'; text = s.message;
  } else if (!s.secure) {
    cls = 'warn'; iconName = 'warning'; head = `${s.label || '系统 DNS'} 已启用`; tag = '未防护'; text = s.message;
  }
  card.className = `status-card ${cls}`;
  icon.innerHTML = ICON[iconName] || ICON.globe;
  label.textContent = head;
  msg.textContent = text;
  pill.textContent = tag;
  renderOverview();
}

function bindNetworkEvents() {
  $('dns-mode-group').addEventListener('change', (event) => {
    const input = event.target.closest('input[name="dnsMode"]');
    if (!input) return;
    dnsModeDraft = input.value;
    netDnsDirty = true;
    updateDnsFormState();
  });
  $('net-doh-provider').addEventListener('change', () => { netDnsDirty = true; updateDnsFormState(); });
  $('net-doh-custom').addEventListener('input', () => { netDnsDirty = true; });

  $('btn-save-dns').addEventListener('click', async () => {
    const payload = {
      ...config.network,
      dnsMode: dnsModeDraft,
      dohProvider: $('net-doh-provider').value,
      dohCustom: $('net-doh-custom').value.trim()
    };
    if (payload.dnsMode !== 'system' && payload.dohProvider === 'custom' && !/^https:\/\/[^\s]+$/i.test(payload.dohCustom)) {
      showToast('自定义 DoH 地址必须以 https:// 开头', 'warn');
      return;
    }
    const btn = $('btn-save-dns');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      const res = await bridge.saveNetwork(payload);
      if (res && res.ok) {
        config.network = res.network;
        netDnsDirty = false;
        $('net-doh-custom').value = res.network.dohCustom || '';
        if (res.status) renderDnsStatus(res.status);
        btn.textContent = '已保存 ✓';
        setTimeout(() => { if (!netDnsDirty) $('btn-save-dns').textContent = '保存 DNS 设置'; if (!btn.disabled) {} }, 1600);
        renderOverview();
      } else {
        btn.textContent = '保存 DNS 设置';
        showToast((res && res.error) || '保存 DNS 设置失败', 'error');
      }
    } catch (err) {
      btn.textContent = '保存 DNS 设置';
      showToast('保存 DNS 设置失败', 'error');
    } finally {
      btn.disabled = false;
    }
  });

  $('proxy-mode-seg').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-mode]');
    if (!btn) return;
    proxyModeDraft = btn.dataset.mode;
    netProxyDirty = true;
    updateProxyFormState();
  });
  for (const id of ['net-proxy-host', 'net-proxy-port', 'net-proxy-user', 'net-proxy-pass']) {
    $(id).addEventListener('input', () => {
      netProxyDirty = true;
      if ($('btn-save-proxy').textContent !== '保存代理设置') $('btn-save-proxy').textContent = '保存代理设置';
    });
  }
  $('btn-save-proxy').addEventListener('click', async () => {
    const host = $('net-proxy-host').value.trim();
    const portText = $('net-proxy-port').value.trim();
    if (proxyModeDraft !== 'direct') {
      if (!host) { showToast('请填写代理主机地址', 'warn'); return; }
      if (!/^\d{1,5}$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535) { showToast('代理端口必须是 1–65535 之间的数字', 'warn'); return; }
    }
    const payload = {
      ...config.network,
      proxyMode: proxyModeDraft,
      proxyHost: host,
      proxyPort: portText,
      proxyUser: $('net-proxy-user').value,
      proxyPass: $('net-proxy-pass').value
    };
    const btn = $('btn-save-proxy');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      const res = await bridge.saveNetwork(payload);
      if (res && res.ok) {
        config.network = res.network;
        netProxyDirty = false;
        proxyModeDraft = res.network.proxyMode;
        dnsModeDraft = res.network.dnsMode;
        $('net-proxy-port').value = res.network.proxyPort ? String(res.network.proxyPort) : '';
        if (res.status) renderDnsStatus(res.status);
        updateProxyFormState();
        btn.textContent = '已保存 ✓';
        setTimeout(() => { if (!netProxyDirty) $('btn-save-proxy').textContent = '保存代理设置'; }, 1600);
        renderOverview();
      } else {
        btn.textContent = '保存代理设置';
        showToast((res && res.error) || '保存代理设置失败', 'error');
      }
    } catch (err) {
      btn.textContent = '保存代理设置';
      showToast('保存代理设置失败', 'error');
    } finally {
      btn.disabled = false;
    }
  });

  document.querySelectorAll('.test-link').forEach((btn) => {
    btn.addEventListener('click', () => {
      bridge.tab('new', { url: btn.dataset.url });
      bridge.tab('close-panel');
    });
  });
}

/* --------------------------------------------------------------------------
   History
   -------------------------------------------------------------------------- */
function dayLabel(ts) {
  const d = new Date(ts);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startToday - startDay) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

async function loadHistory() {
  try {
    const res = await bridge.history.list();
    if (res && res.ok) {
      historyEntries = (res.entries || []).slice().sort((a, b) => b.visitedAt - a.visitedAt);
      historyLoaded = true;
      renderHistory();
    }
  } catch (_) {}
}

function renderHistory() {
  const list = $('history-list');
  const total = historyEntries.length;
  const q = historyQuery.trim().toLowerCase();
  const filtered = q
    ? historyEntries.filter((e) => String(e.title || '').toLowerCase().includes(q) || String(e.url || '').toLowerCase().includes(q))
    : historyEntries;
  $('history-count').textContent = q ? `${filtered.length} / ${total} 条` : `${total} 条`;
  list.innerHTML = '';

  if (!filtered.length) {
    const empty = el('div', 'empty-state');
    empty.innerHTML = ICON.emptyHistory;
    const text = el('div');
    const b = el('b', null, q ? '没有匹配的历史记录' : '还没有浏览记录');
    const span = el('span', null, q ? '换一个关键词试试，或清空搜索框。' : '访问过的网页会加密保存在本机，只有你能看到。');
    text.append(b, span);
    empty.append(text);
    list.append(empty);
    return;
  }

  const slice = filtered.slice(0, historyLimit);
  let currentLabel = '';
  let group = null;
  let groupCount = 0;
  const flushGroup = () => {
    if (group) {
      const c = el('span', null, `${groupCount} 条`);
      group.querySelector('.list-group-title').append(c);
      list.append(group);
    }
  };
  for (const entry of slice) {
    const label = dayLabel(entry.visitedAt);
    if (label !== currentLabel) {
      flushGroup();
      currentLabel = label;
      groupCount = 0;
      group = el('div', 'list-group');
      group.append(el('div', 'list-group-title', label));
    }
    groupCount += 1;
    const d = new Date(entry.visitedAt);
    const item = el('div', 'history-item');
    item.append(el('div', 'history-time', `${pad2(d.getHours())}:${pad2(d.getMinutes())}`));
    const open = el('button', 'history-open');
    open.type = 'button';
    open.dataset.url = entry.url;
    open.title = entry.url;
    open.append(el('span', 'history-title', entry.title || formatHost(entry.url)), el('span', 'history-url', entry.url));
    const del = el('button', 'row-btn danger');
    del.type = 'button';
    del.dataset.deleteId = entry.id;
    del.title = '删除这条记录';
    del.setAttribute('aria-label', '删除这条记录');
    del.innerHTML = ICON.trash;
    item.append(open, del);
    group.append(item);
  }
  flushGroup();

  if (filtered.length > slice.length) {
    const more = el('button', 'load-more', `显示更多（剩余 ${filtered.length - slice.length} 条）`);
    more.type = 'button';
    more.id = 'history-load-more';
    list.append(more);
  }
}

function bindHistoryEvents() {
  $('history-search').addEventListener('input', (event) => {
    historyQuery = event.target.value;
    historyLimit = 70;
    renderHistory();
  });
  $('btn-history-clear').addEventListener('click', async () => {
    if (!historyEntries.length) { showToast('浏览历史已经是空的', 'info'); return; }
    const ok = await askConfirm({
      title: '清除全部浏览历史？',
      text: `将永久删除本机加密保存的 ${historyEntries.length} 条访问记录，操作不可恢复。`,
      okLabel: '清除全部'
    });
    if (!ok) return;
    const res = await bridge.history.clear();
    if (res && res.ok) {
      historyEntries = [];
      renderHistory();
      showToast('已清除全部浏览历史', 'success');
    }
  });
  $('history-list').addEventListener('click', async (event) => {
    if (event.target.closest('#history-load-more')) {
      historyLimit += 70;
      renderHistory();
      return;
    }
    const del = event.target.closest('[data-delete-id]');
    if (del) {
      const res = await bridge.history.remove(del.dataset.deleteId);
      if (res && res.ok) {
        historyEntries = historyEntries.filter((e) => e.id !== del.dataset.deleteId);
        renderHistory();
      }
      return;
    }
    const open = event.target.closest('.history-open');
    if (open && open.dataset.url) {
      bridge.tab('navigate', { input: open.dataset.url });
      bridge.tab('close-panel');
    }
  });
}

/* --------------------------------------------------------------------------
   Cookies
   -------------------------------------------------------------------------- */
function scheduleLoadCookies(delay = 180) {
  if (cookiesReloadTimer) clearTimeout(cookiesReloadTimer);
  cookiesReloadTimer = setTimeout(() => {
    cookiesReloadTimer = null;
    if (state && state.panelOpen && activeSection === 'cookies') loadCookies();
  }, delay);
}

async function loadCookies() {
  try {
    const res = await bridge.cookies.list();
    if (res && res.ok) {
      cookieEntries = res.cookies || [];
      cookieCurrentSite = res.currentSite || '';
      cookieLoaded = true;
      renderCookies();
    }
  } catch (_) {}
}

function cookieGroupKey(domain) {
  return String(domain || '').replace(/^\./, '').toLowerCase();
}

function renderCookies() {
  const list = $('cookie-list');
  const total = cookieEntries.length;
  const q = cookieQuery.trim().toLowerCase();
  const indexed = cookieEntries.map((cookie, index) => ({ cookie, index }));
  const filtered = q
    ? indexed.filter(({ cookie }) => String(cookie.domain || '').toLowerCase().includes(q) || String(cookie.name || '').toLowerCase().includes(q))
    : indexed;
  $('cookie-count').textContent = q ? `${filtered.length} / ${total} 个` : `${total} 个`;
  $('btn-cookie-export').textContent = q ? '导出筛选结果' : '导出全部 Cookie';
  $('btn-cookie-export').disabled = !filtered.length || $('btn-cookie-import').disabled;
  const siteBtn = $('btn-cookie-clear-site');
  $('cookie-site-label').textContent = cookieCurrentSite ? cookieCurrentSite : '';
  siteBtn.disabled = !cookieCurrentSite;
  siteBtn.title = cookieCurrentSite ? `清除 ${cookieCurrentSite} 及其子域名的 Cookie` : '当前标签页没有可清理的站点';
  list.innerHTML = '';

  if (!filtered.length) {
    const empty = el('div', 'empty-state');
    empty.innerHTML = ICON.emptyCookie;
    const text = el('div');
    const b = el('b', null, q ? '没有匹配的 Cookie' : '还没有可查看的 Cookie');
    const span = el('span', null, q ? '换一个域名或名称关键词试试。' : '访问需要 Cookie 的网站后，可在这里查看、编辑或新增 Cookie。');
    text.append(b, span);
    empty.append(text);
    list.append(empty);
    return;
  }

  const groups = new Map();
  for (const item of filtered) {
    const key = cookieGroupKey(item.cookie.domain) || '(unknown)';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  for (const [domain, items] of groups) {
    const group = el('div', 'cookie-group');
    const head = el('div', 'cookie-group-head');
    head.append(el('span', 'cookie-domain', domain));
    head.append(el('span', 'cookie-group-count', `${items.length} 个`));
    const delGroup = el('button', 'row-btn danger');
    delGroup.type = 'button';
    delGroup.dataset.deleteGroup = domain;
    delGroup.title = `删除 ${domain} 的全部 Cookie`;
    delGroup.setAttribute('aria-label', `删除 ${domain} 的全部 Cookie`);
    delGroup.innerHTML = ICON.trash;
    head.append(delGroup);
    group.append(head);

    for (const { cookie, index } of items) {
      const row = el('div', 'cookie-row');
      row.dataset.index = String(index);
      const info = el('div', 'cookie-info');
      const nameLine = el('div', 'cookie-name-line');
      nameLine.append(el('span', 'cookie-name', cookie.name || '(未命名)'));
      if (cookie.session) nameLine.append(el('span', 'flag session', 'session'));
      if (cookie.secure) nameLine.append(el('span', 'flag secure', 'secure'));
      if (cookie.httpOnly) nameLine.append(el('span', 'flag httponly', 'httponly'));
      if (cookie.sameSite && cookie.sameSite !== 'unspecified') {
        const label = cookie.sameSite === 'no_restriction' ? 'SameSite=None' : cookie.sameSite === 'lax' ? 'SameSite=Lax' : 'SameSite=Strict';
        nameLine.append(el('span', 'flag', label));
      }
      const val = String(cookie.value || '');
      const shown = val.length > 56 ? `${val.slice(0, 56)}…` : (val || '（空值）');
      const valLine = el('div', 'cookie-value', shown);
      valLine.title = val.length > 56 ? val : '';
      const parts = [`Path ${cookie.path || '/'}`];
      parts.push(cookie.session ? '会话结束失效' : (cookie.expirationDate ? `到期 ${formatLocalDateTime(cookie.expirationDate)}` : '未知过期时间'));
      const meta = el('div', 'cookie-meta', parts.join(' · '));
      info.append(nameLine, valLine, meta);

      const edit = el('button', 'row-btn');
      edit.type = 'button';
      edit.dataset.editIndex = String(index);
      edit.title = '编辑 Cookie';
      edit.setAttribute('aria-label', '编辑 Cookie');
      edit.innerHTML = ICON.pencil;
      const del = el('button', 'row-btn danger');
      del.type = 'button';
      del.dataset.deleteIndex = String(index);
      del.title = '删除 Cookie';
      del.setAttribute('aria-label', '删除 Cookie');
      del.innerHTML = ICON.trash;
      row.append(info, edit, del);
      group.append(row);
    }
    list.append(group);
  }
}

function updateCookieExpiryState() {
  const session = $('cf-session').checked;
  const expires = $('cf-expires');
  expires.disabled = session;
  if (!session && !expires.value) {
    const d = new Date(Date.now() + 30 * 86400000);
    expires.value = toLocalInputValue(Math.floor(d.getTime() / 1000));
  }
}

function showCookieError(message) {
  const box = $('cf-error');
  box.textContent = message;
  box.hidden = !message;
}

function openCookieModal(cookie) {
  cookieEditing = cookie ? clone(cookie) : null;
  $('cookie-modal-title').textContent = cookie ? '编辑 Cookie' : '添加 Cookie';
  $('cf-name').value = cookie ? cookie.name : '';
  $('cf-value').value = cookie ? cookie.value : '';
  $('cf-domain').value = cookie ? cookie.domain : (cookieCurrentSite || '');
  $('cf-path').value = cookie ? (cookie.path || '/') : '/';
  $('cf-samesite').value = cookie && cookie.sameSite ? cookie.sameSite : 'unspecified';
  $('cf-session').checked = cookie ? !!cookie.session : true;
  $('cf-secure').checked = cookie ? !!cookie.secure : false;
  $('cf-httponly').checked = cookie ? !!cookie.httpOnly : false;
  if (cookie && !cookie.session && cookie.expirationDate) {
    $('cf-expires').value = toLocalInputValue(cookie.expirationDate);
  } else if (cookie && !cookie.session) {
    $('cf-expires').value = '';
  } else {
    const d = new Date(Date.now() + 30 * 86400000);
    $('cf-expires').value = toLocalInputValue(Math.floor(d.getTime() / 1000));
  }
  $('cf-expires').disabled = $('cf-session').checked;
  showCookieError('');
  $('cookie-save').disabled = false;
  $('cookie-save').textContent = cookie ? '保存修改' : '保存 Cookie';
  $('cookie-modal').hidden = false;
  setTimeout(() => { ($('cf-name').value ? $('cf-value') : $('cf-name')).focus(); }, 30);
}

function closeCookieModal() {
  $('cookie-modal').hidden = true;
  cookieEditing = null;
  cookieSaving = false;
  showCookieError('');
}

function openBackupModal(action) {
  const exporting = action === 'export';
  $('backup-form').dataset.action = action;
  $('backup-form').dataset.query = cookieQuery.trim();
  $('backup-title').textContent = exporting ? $('btn-cookie-export').textContent : '导入加密备份';
  $('backup-repeat-label').hidden = !exporting;
  $('backup-repeat').required = exporting;
  $('backup-password').autocomplete = exporting ? 'new-password' : 'off';
  $('backup-hint').textContent = exporting
    ? '备份可能包含登录凭据。请妥善保管文件和密码，忘记密码无法恢复。分区 Cookie 会跳过。'
    : '仅导入自己信任的 Veil 备份。导入不受搜索条件限制，确认后才会写入。';
  $('backup-submit').textContent = exporting ? '选择保存位置' : '选择备份文件';
  $('backup-modal').hidden = false;
  $('backup-password').focus();
}

function closeBackupModal() {
  $('backup-modal').hidden = true;
  $('backup-error').hidden = true;
  $('backup-form').reset();
}

async function submitBackup(event) {
  event.preventDefault();
  const { action, query } = $('backup-form').dataset;
  const password = $('backup-password').value;
  if (action === 'export' && password !== $('backup-repeat').value) {
    $('backup-error').hidden = false;
    $('backup-repeat').focus();
    return;
  }
  closeBackupModal();
  $('btn-cookie-import').disabled = $('btn-cookie-export').disabled = true;
  const status = $('backup-status');
  status.hidden = false;
  status.textContent = '正在处理 Cookie 备份…';
  try {
    const res = await bridge.cookies.transfer({ action, query, password });
    if (res.canceled) { status.hidden = true; return; }
    if (!res.ok) { status.textContent = res.error; return; }
    const verb = action === 'export' ? '导出' : '导入';
    status.textContent = `已${verb} ${res.count} 个 Cookie，跳过 ${res.skipped} 个` +
      (res.failed ? `，写入失败 ${res.failed} 个` : '');
    if (action === 'import') await loadCookies();
  } catch {
    status.textContent = 'Cookie 备份操作失败，请重试';
  } finally {
    $('btn-cookie-import').disabled = false;
    renderCookies();
  }
}

function bindCookieEvents() {
  $('btn-cookie-import').addEventListener('click', () => openBackupModal('import'));
  $('btn-cookie-export').addEventListener('click', () => openBackupModal('export'));
  $('backup-form').addEventListener('submit', submitBackup);
  $('backup-cancel').addEventListener('click', closeBackupModal);
  $('backup-backdrop').addEventListener('click', closeBackupModal);
  $('cookie-search').addEventListener('input', (event) => { cookieQuery = event.target.value; renderCookies(); });
  $('btn-cookie-add').addEventListener('click', () => openCookieModal(null));
  $('btn-cookie-refresh').addEventListener('click', () => loadCookies());
  $('btn-cookie-clear-site').addEventListener('click', async () => {
    if (!cookieCurrentSite) return;
    const ok = await askConfirm({
      title: `清除 ${cookieCurrentSite} 的 Cookie？`,
      text: `将删除 ${cookieCurrentSite} 及其子域名下的全部 Cookie，当前登录状态可能失效。`,
      okLabel: '清除站点 Cookie'
    });
    if (!ok) return;
    const res = await bridge.cookies.clearSite(cookieCurrentSite);
    if (res && res.ok) {
      await loadCookies();
      showToast(`已清除 ${cookieCurrentSite} 的 ${res.removed || 0} 个 Cookie`, 'success');
    } else {
      showToast((res && res.error) || '清除失败', 'error');
    }
  });
  $('btn-cookie-clear-all').addEventListener('click', async () => {
    if (!cookieEntries.length) { showToast('当前没有 Cookie 可清除', 'info'); return; }
    const ok = await askConfirm({
      title: '清除全部 Cookie？',
      text: `将删除全部 ${cookieEntries.length} 个 Cookie，所有网站的登录状态都会失效，操作不可恢复。`,
      okLabel: '清除全部'
    });
    if (!ok) return;
    const res = await bridge.cookies.clear();
    if (res && res.ok) {
      await loadCookies();
      showToast('已清除全部 Cookie', 'success');
    }
  });
  $('cookie-list').addEventListener('click', async (event) => {
    const delGroup = event.target.closest('[data-delete-group]');
    if (delGroup) {
      const domain = delGroup.dataset.deleteGroup;
      const items = cookieEntries.filter((c) => cookieGroupKey(c.domain) === domain);
      const ok = await askConfirm({
        title: `删除 ${domain} 的全部 Cookie？`,
        text: `将移除该域名下的 ${items.length} 个 Cookie，操作不可恢复。`,
        okLabel: '全部删除'
      });
      if (!ok) return;
      for (const c of items) { try { await bridge.cookies.remove(c); } catch (_) {} }
      await loadCookies();
      return;
    }
    const del = event.target.closest('[data-delete-index]');
    if (del) {
      const cookie = cookieEntries[Number(del.dataset.deleteIndex)];
      if (!cookie) return;
      const res = await bridge.cookies.remove(cookie);
      if (res && res.ok) await loadCookies();
      else showToast((res && res.error) || '删除 Cookie 失败', 'error');
      return;
    }
    const edit = event.target.closest('[data-edit-index]');
    if (edit) {
      const cookie = cookieEntries[Number(edit.dataset.editIndex)];
      if (cookie) openCookieModal(cookie);
      return;
    }
    const row = event.target.closest('.cookie-row');
    if (row) {
      const cookie = cookieEntries[Number(row.dataset.index)];
      if (cookie) openCookieModal(cookie);
    }
  });

  $('cf-session').addEventListener('change', updateCookieExpiryState);
  $('cookie-cancel').addEventListener('click', closeCookieModal);
  $('cookie-modal-close').addEventListener('click', closeCookieModal);
  $('cookie-modal-backdrop').addEventListener('click', closeCookieModal);
  $('cookie-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (cookieSaving) return;
    showCookieError('');
    const session = $('cf-session').checked;
    let expirationDate = null;
    if (!session) {
      const raw = $('cf-expires').value;
      const parsed = raw ? new Date(raw) : null;
      if (!parsed || Number.isNaN(parsed.getTime())) {
        showCookieError('请选择有效的过期时间，或勾选“会话 Cookie”。');
        return;
      }
      expirationDate = Math.floor(parsed.getTime() / 1000);
      if (expirationDate <= Math.floor(Date.now() / 1000) + 1) {
        showCookieError('过期时间必须晚于当前时间。');
        return;
      }
    }
    const cookie = {
      name: $('cf-name').value.trim(),
      value: $('cf-value').value,
      domain: $('cf-domain').value.trim().toLowerCase(),
      path: $('cf-path').value.trim() || '/',
      secure: $('cf-secure').checked,
      httpOnly: $('cf-httponly').checked,
      session,
      sameSite: $('cf-samesite').value,
      expirationDate
    };
    cookieSaving = true;
    $('cookie-save').disabled = true;
    $('cookie-save').textContent = '保存中…';
    try {
      const res = await bridge.cookies.set({ original: cookieEditing, cookie });
      if (res && res.ok) {
        const wasEditing = !!cookieEditing;
        closeCookieModal();
        await loadCookies();
        showToast(wasEditing ? 'Cookie 修改已保存' : 'Cookie 已添加', 'success');
      } else {
        cookieSaving = false;
        $('cookie-save').disabled = false;
        $('cookie-save').textContent = cookieEditing ? '保存修改' : '保存 Cookie';
        showCookieError((res && res.error) || '保存 Cookie 失败');
      }
    } catch (err) {
      cookieSaving = false;
      $('cookie-save').disabled = false;
      $('cookie-save').textContent = cookieEditing ? '保存修改' : '保存 Cookie';
      showCookieError('保存 Cookie 失败，请重试。');
    }
  });
}

/* --------------------------------------------------------------------------
   Confirm modal
   -------------------------------------------------------------------------- */
function askConfirm({ title, text, okLabel = '确认', danger = true }) {
  return new Promise((resolve) => {
    if (confirmResolver) { const prev = confirmResolver; confirmResolver = null; $('confirm-modal').hidden = true; prev(false); }
    confirmResolver = resolve;
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    const ok = $('confirm-ok');
    ok.textContent = okLabel;
    ok.className = `btn btn-small ${danger ? 'btn-danger' : 'btn-primary'}`;
    $('confirm-modal').hidden = false;
    setTimeout(() => ok.focus(), 30);
  });
}

function resolveConfirm(value) {
  $('confirm-modal').hidden = true;
  if (confirmResolver) {
    const r = confirmResolver;
    confirmResolver = null;
    r(value);
  }
}

function bindConfirmEvents() {
  $('confirm-ok').addEventListener('click', () => resolveConfirm(true));
  $('confirm-cancel').addEventListener('click', () => resolveConfirm(false));
  $('confirm-backdrop').addEventListener('click', () => resolveConfirm(false));
}

/* --------------------------------------------------------------------------
   Privacy settings & data cleanup
   -------------------------------------------------------------------------- */
function syncPrivacyUI() {
  if (!config || !config.privacy) return;
  for (const [id, key] of Object.entries(PRIVACY_SWITCHES)) {
    const node = $(id);
    if (node) node.setAttribute('aria-checked', config.privacy[key] ? 'true' : 'false');
  }
}

async function togglePrivacy(key) {
  if (privacyBusy) return;
  privacyBusy = true;
  const previous = clone(config.privacy);
  const next = { ...config.privacy, [key]: !config.privacy[key] };
  config.privacy = next;
  syncPrivacyUI();
  try {
    const res = await bridge.savePrivacy(next);
    if (res && res.ok) config.privacy = res.privacy;
    else {
      config.privacy = previous;
      syncPrivacyUI();
      showToast((res && res.error) || '保存隐私设置失败', 'error');
    }
  } catch (_) {
    config.privacy = previous;
    syncPrivacyUI();
    showToast('保存隐私设置失败', 'error');
  }
  privacyBusy = false;
  renderOverview();
}

function renderAbout() {
  if (!boot) return;
  $('about-version').textContent = `版本 ${boot.meta.version} · Chromium ${boot.meta.chrome} · Electron ${boot.meta.electron}`;
  $('about-datadir').textContent = boot.meta.dataDir || '~/.config/veil-browser';
}

function bindSettingsEvents() {
  for (const [id, key] of Object.entries(PRIVACY_SWITCHES)) {
    const node = $(id);
    if (node) node.addEventListener('click', () => togglePrivacy(key));
  }
  document.querySelectorAll('.clean-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const kind = btn.dataset.clean;
      if (kind === 'history') {
        const ok = await askConfirm({ title: '清除全部浏览历史？', text: '将永久删除本机加密保存的全部访问记录，操作不可恢复。', okLabel: '清除历史' });
        if (!ok) return;
        const res = await bridge.history.clear();
        if (res && res.ok) { historyEntries = []; historyLoaded = true; renderHistory(); showToast('浏览历史已清除', 'success'); }
      } else if (kind === 'cookies') {
        const ok = await askConfirm({ title: '清除全部 Cookie？', text: '将删除全部站点的 Cookie，所有登录状态都会失效，操作不可恢复。', okLabel: '清除 Cookie' });
        if (!ok) return;
        const res = await bridge.cookies.clear();
        if (res && res.ok) { await loadCookies(); showToast('全部 Cookie 已清除', 'success'); }
      } else if (kind === 'storage') {
        const ok = await askConfirm({ title: '清除缓存与本地存储？', text: '将清除 HTTP 缓存、localStorage、IndexedDB、Service Worker 与 Cache Storage；不会删除历史记录和 Cookie。', okLabel: '清除缓存与存储' });
        if (!ok) return;
        const res = await bridge.clearData('storage');
        if (res && res.ok) showToast('缓存与本地存储已清除', 'success');
        else showToast((res && res.error) || '清理失败', 'error');
      }
    });
  });
  $('btn-reset-config').addEventListener('click', async () => {
    const ok = await askConfirm({
      title: '恢复默认隐私配置？',
      text: '时区、语言、字体、WebRTC、DNS 与代理设置将恢复为默认的「美国 · 纽约 / macOS」防追踪画像，隐私开关一并重置。历史记录与 Cookie 不会被删除。',
      okLabel: '恢复默认配置'
    });
    if (!ok) return;
    fpDirty = false;
    netDnsDirty = false;
    netProxyDirty = false;
    const res = await bridge.resetConfig();
    if (res && res.ok && res.config) {
      config = res.config;
      fpDraft = clone(config.fingerprint);
      syncPrivacyUI();
      populateNetworkForm();
      renderOverview();
      renderFpForm();
    } else {
      showToast((res && res.error) || '恢复默认配置失败', 'error');
    }
  });
}

/* --------------------------------------------------------------------------
   Config change from main
   -------------------------------------------------------------------------- */
function applyConfigState(cfg) {
  config = cfg;
  if (!fpDraft) fpDraft = clone(config.fingerprint);
  if (!fpDirty) fpDraft = clone(config.fingerprint);
  if (!netDnsDirty && !netProxyDirty) {
    populateNetworkForm();
  }
  syncPrivacyUI();
  if (activeSection === 'fingerprint' && state && state.panelOpen && !fpDirty && !fpSaving) renderFpForm();
  renderOverview();
  renderAbout();
}

/* --------------------------------------------------------------------------
   Global keyboard shortcuts inside the UI window
   -------------------------------------------------------------------------- */
function bindGlobalKeys() {
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!$('backup-modal').hidden) { event.preventDefault(); closeBackupModal(); return; }
    if (!$('cookie-modal').hidden) { event.preventDefault(); closeCookieModal(); return; }
    if (!$('confirm-modal').hidden) { event.preventDefault(); resolveConfirm(false); return; }
  });
}

/* --------------------------------------------------------------------------
   Bootstrap
   -------------------------------------------------------------------------- */
async function init() {
  bindChromeEvents();
  bindOverviewEvents();
  bindFingerprintEvents();
  bindNetworkEvents();
  bindHistoryEvents();
  bindCookieEvents();
  bindConfirmEvents();
  bindSettingsEvents();
  bindGlobalKeys();

  bridge.onState((next) => {
    if (!boot) { pendingState = next; return; }
    applyState(next);
  });
  bridge.onConfig((cfg) => {
    if (!boot) return;
    applyConfigState(cfg);
  });
  bridge.onToast((payload) => {
    if (payload && payload.message) showToast(payload.message, payload.tone || 'info');
  });
  bridge.onNetworkStatus((status) => {
    netStatus = status;
    if (boot) { renderDnsStatus(status); renderOverview(); }
  });
  bridge.onHistoryChanged(() => {
    if (historyLoaded || activeSection === 'history') loadHistory();
  });
  bridge.onCookiesChanged(() => {
    if (boot && state && state.panelOpen && activeSection === 'cookies') scheduleLoadCookies(140);
  });
  bridge.onFocusAddress(() => {
    addressInput.focus();
    addressInput.select();
  });

  const b = await bridge.bootstrap();
  boot = b;
  config = b.config;
  netStatus = b.networkStatus || null;
  fpDraft = clone(config.fingerprint);
  initSelectOptions();
  renderAbout();
  syncPrivacyUI();
  resetNetDraftsFromConfig();
  populateNetworkForm();
  renderFpForm();
  renderDnsStatus(netStatus);
  applyState(pendingState || b.state, true);
  loadHistory();
  window.__veilBoot = b;
}

window.addEventListener('error', (event) => {
  window.__veilUiError = String((event && event.message) || 'error');
});
window.addEventListener('unhandledrejection', (event) => {
  window.__veilUiError = String((event && event.reason) || 'unhandledrejection');
});

init().catch((err) => {
  window.__veilUiError = String((err && err.message) || err);
  console.error('[veil ui] init failed', err);
});
