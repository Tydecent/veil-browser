'use strict';

const fs = require('fs');
const path = require('path');

const PLATFORM_FONTS = {
  macos: [
    'Helvetica Neue', 'Helvetica', 'Arial', 'Arial Unicode MS', 'Times New Roman',
    'Georgia', 'Courier New', 'Verdana', 'Trebuchet MS', 'Menlo', 'Monaco', 'SF Pro Text'
  ],
  windows: [
    'Arial', 'Arial Black', 'Calibri', 'Cambria', 'Candara', 'Comic Sans MS',
    'Consolas', 'Courier New', 'Georgia', 'Impact', 'Segoe UI', 'Tahoma',
    'Times New Roman', 'Trebuchet MS', 'Verdana'
  ],
  linux: [
    'DejaVu Sans', 'DejaVu Serif', 'DejaVu Sans Mono', 'Liberation Sans',
    'Liberation Serif', 'Liberation Mono', 'Noto Sans', 'Noto Serif', 'Noto Sans Mono'
  ]
};

const PLATFORM_INFO = {
  macos: { label: 'macOS', detail: 'Apple Silicon · MacIntel', short: 'macOS', apple: true },
  windows: { label: 'Windows', detail: 'Windows 11 · Win32', short: 'Windows', apple: false },
  linux: { label: 'Linux', detail: 'Ubuntu · Linux x86_64', short: 'Linux', apple: false }
};

const PRESETS = [
  {
    id: 'us-ny-mac', name: '美国 · 纽约', tagline: 'macOS · English', platform: 'macos',
    timezone: 'America/New_York', language: 'en-US', languages: ['en-US', 'en'], locale: 'en-US'
  },
  {
    id: 'jp-tokyo-mac', name: '日本 · 东京', tagline: 'macOS · 日本語', platform: 'macos',
    timezone: 'Asia/Tokyo', language: 'ja-JP', languages: ['ja-JP', 'ja', 'en'], locale: 'ja-JP'
  },
  {
    id: 'us-ny-win', name: '美国 · 纽约', tagline: 'Windows · English', platform: 'windows',
    timezone: 'America/New_York', language: 'en-US', languages: ['en-US', 'en'], locale: 'en-US'
  },
  {
    id: 'de-berlin-linux', name: '德国 · 柏林', tagline: 'Linux · Deutsch', platform: 'linux',
    timezone: 'Europe/Berlin', language: 'de-DE', languages: ['de-DE', 'de', 'en'], locale: 'de-DE'
  }
];

const TIMEZONE_GROUPS = [
  {
    label: '美洲',
    zones: [
      ['America/New_York', '纽约 · 美国东岸'], ['America/Chicago', '芝加哥 · 美国中部'],
      ['America/Denver', '丹佛 · 美国山地'], ['America/Los_Angeles', '洛杉矶 · 美国西岸'],
      ['America/Anchorage', '安克雷奇 · 阿拉斯加'], ['Pacific/Honolulu', '檀香山 · 夏威夷'],
      ['America/Toronto', '多伦多 · 加拿大'], ['America/Vancouver', '温哥华 · 加拿大'],
      ['America/Mexico_City', '墨西哥城 · 墨西哥'], ['America/Bogota', '波哥大 · 哥伦比亚'],
      ['America/Sao_Paulo', '圣保罗 · 巴西'], ['America/Argentina/Buenos_Aires', '布宜诺斯艾利斯 · 阿根廷']
    ]
  },
  {
    label: '欧洲',
    zones: [
      ['Europe/London', '伦敦 · 英国'], ['Europe/Dublin', '都柏林 · 爱尔兰'],
      ['Europe/Lisbon', '里斯本 · 葡萄牙'], ['Europe/Paris', '巴黎 · 法国'],
      ['Europe/Berlin', '柏林 · 德国'], ['Europe/Amsterdam', '阿姆斯特丹 · 荷兰'],
      ['Europe/Madrid', '马德里 · 西班牙'], ['Europe/Rome', '罗马 · 意大利'],
      ['Europe/Zurich', '苏黎世 · 瑞士'], ['Europe/Stockholm', '斯德哥尔摩 · 瑞典'],
      ['Europe/Warsaw', '华沙 · 波兰'], ['Europe/Athens', '雅典 · 希腊'],
      ['Europe/Helsinki', '赫尔辛基 · 芬兰'], ['Europe/Moscow', '莫斯科 · 俄罗斯'],
      ['Europe/Istanbul', '伊斯坦布尔 · 土耳其']
    ]
  },
  {
    label: '亚太',
    zones: [
      ['Asia/Tokyo', '东京 · 日本'], ['Asia/Seoul', '首尔 · 韩国'],
      ['Asia/Singapore', '新加坡'], ['Asia/Bangkok', '曼谷 · 泰国'],
      ['Asia/Jakarta', '雅加达 · 印度尼西亚'], ['Asia/Kolkata', '孟买 · 印度'],
      ['Asia/Dubai', '迪拜 · 阿联酋'], ['Asia/Jerusalem', '特拉维夫 · 以色列'],
      ['Australia/Sydney', '悉尼 · 澳大利亚'], ['Australia/Melbourne', '墨尔本 · 澳大利亚'],
      ['Australia/Perth', '珀斯 · 澳大利亚'], ['Pacific/Auckland', '奥克兰 · 新西兰']
    ]
  },
  {
    label: '其他',
    zones: [
      ['UTC', '协调世界时 UTC'], ['Africa/Cairo', '开罗 · 埃及'],
      ['Africa/Johannesburg', '约翰内斯堡 · 南非'], ['Africa/Lagos', '拉各斯 · 尼日利亚'],
      ['Asia/Hong_Kong', '香港 · 中国', 'medium'], ['Asia/Taipei', '台北 · 中国', 'medium'],
      ['Asia/Shanghai', '上海 · 中国', 'high']
    ]
  }
];

const LANGUAGES = [
  { code: 'en-US', label: 'English (United States)' },
  { code: 'en-GB', label: 'English (United Kingdom)' },
  { code: 'en-CA', label: 'English (Canada)' },
  { code: 'en-AU', label: 'English (Australia)' },
  { code: 'ja-JP', label: '日本語 (日本)' },
  { code: 'de-DE', label: 'Deutsch (Deutschland)' },
  { code: 'fr-FR', label: 'Français (France)' },
  { code: 'es-ES', label: 'Español (España)' },
  { code: 'it-IT', label: 'Italiano (Italia)' },
  { code: 'pt-BR', label: 'Português (Brasil)' },
  { code: 'ko-KR', label: '한국어 (대한민국)' },
  { code: 'ru-RU', label: 'Русский (Россия)' },
  { code: 'zh-CN', label: '简体中文 (中国大陆)' },
  { code: 'zh-TW', label: '繁體中文 (中国台湾)' },
  { code: 'zh-HK', label: '繁體中文 (中国香港)' }
];

const CN_TIMEZONES = new Set([
  'Asia/Shanghai', 'Asia/Urumqi', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin', 'Asia/Kashgar'
]);
const GREATER_CN_TIMEZONES = new Set(['Asia/Hong_Kong', 'Asia/Macau', 'Asia/Taipei']);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function canonicalLocale(input, fallback) {
  if (typeof input !== 'string') return fallback;
  const raw = input.trim().replace(/_/g, '-');
  if (!raw || raw.length > 35 || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(raw)) return fallback;
  try {
    const list = Intl.getCanonicalLocales(raw);
    return list[0] || fallback;
  } catch (_) {
    return fallback;
  }
}

function canonicalTimezone(input, fallback) {
  if (typeof input !== 'string') return fallback;
  const raw = input.trim();
  if (!raw || raw.length > 64) return fallback;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: raw }).format(new Date());
    return raw;
  } catch (_) {
    return fallback;
  }
}

function sanitizeLanguages(input, primary) {
  const first = canonicalLocale(primary, 'en-US');
  const list = [];
  const rawList = Array.isArray(input) ? input : String(input || '').split(',');
  for (const item of rawList) {
    const code = canonicalLocale(String(item || '').trim(), null);
    if (code && !list.some((x) => x.toLowerCase() === code.toLowerCase())) list.push(code);
    if (list.length >= 10) break;
  }
  if (!list.length || list[0].toLowerCase() !== first.toLowerCase()) {
    const rest = list.filter((x) => x.toLowerCase() !== first.toLowerCase() && x.toLowerCase() !== first.split('-')[0].toLowerCase());
    list.length = 0;
    list.push(first);
    const base = first.split('-')[0];
    if (base.toLowerCase() !== first.toLowerCase()) list.push(base);
    for (const x of rest) {
      if (!list.some((y) => y.toLowerCase() === x.toLowerCase()) && list.length < 10) list.push(x);
    }
  }
  return list;
}

function buildAcceptLanguage(languages) {
  const qs = ['1', '0.9', '0.8', '0.7', '0.6', '0.5', '0.4', '0.3', '0.2', '0.1'];
  return languages.slice(0, 10).map((lang, index) => {
    const q = qs[index] || '0.1';
    if (index === 0) return q === '1' ? lang : `${lang};q=${q}`;
    return `${lang};q=${q}`;
  }).join(',');
}

function sanitizeFonts(input, platform) {
  const list = [];
  const raw = Array.isArray(input) ? input : [];
  for (const item of raw) {
    const name = String(item || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 64);
    if (!name) continue;
    if (list.some((x) => x.toLowerCase() === name.toLowerCase())) continue;
    list.push(name);
    if (list.length >= 40) break;
  }
  if (!list.length) return PLATFORM_FONTS[platform].slice();
  return list;
}

function defaultConfig() {
  return {
    version: 1,
    fingerprint: {
      preset: 'us-ny-mac',
      platform: 'macos',
      timezone: 'America/New_York',
      timezoneEnabled: true,
      offsetEnabled: true,
      language: 'en-US',
      languages: ['en-US', 'en'],
      languageEnabled: true,
      locale: 'en-US',
      localeEnabled: true,
      fontsEnabled: true,
      fonts: PLATFORM_FONTS.macos.slice(),
      webrtcMode: 'block',
      webglEnabled: true,
      hwEnabled: true
    },
    network: {
      dnsMode: 'smart',
      dohProvider: 'auto',
      dohCustom: '',
      proxyMode: 'direct',
      proxyHost: '',
      proxyPort: '',
      proxyUser: '',
      proxyPass: ''
    },
    privacy: {
      recordHistory: true,
      clearHistoryOnExit: false,
      clearCookiesOnExit: false,
      blockThirdPartyCookies: true,
      sendGpc: true,
      trimReferrer: true
    },
    ui: {
      panelOpen: false,
      lastPanel: 'overview'
    }
  };
}

function sanitizeNetwork(raw, fallback) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const base = fallback || defaultConfig().network;
  const out = { ...base };
  if (['smart', 'secure', 'system'].includes(src.dnsMode)) out.dnsMode = src.dnsMode;
  if (['auto', 'cloudflare', 'google', 'quad9', 'alidns', 'custom'].includes(src.dohProvider)) out.dohProvider = src.dohProvider;
  if (typeof src.dohCustom === 'string') {
    const url = src.dohCustom.trim();
    if (!url) out.dohCustom = '';
    else if (/^https:\/\/[^\s]+$/i.test(url) && url.length <= 300) out.dohCustom = url;
  }
  if (['direct', 'socks5', 'http'].includes(src.proxyMode)) out.proxyMode = src.proxyMode;
  if (typeof src.proxyHost === 'string') out.proxyHost = src.proxyHost.trim().slice(0, 255);
  if (src.proxyPort !== undefined) {
    const port = String(src.proxyPort || '').trim();
    out.proxyPort = /^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535 ? Number(port) : '';
  }
  if (typeof src.proxyUser === 'string') out.proxyUser = src.proxyUser.slice(0, 128);
  if (typeof src.proxyPass === 'string') out.proxyPass = src.proxyPass.slice(0, 256);
  if (out.proxyMode === 'direct') {
    out.proxyHost = '';
    out.proxyPort = '';
    out.proxyUser = '';
    out.proxyPass = '';
  }
  return out;
}

function sanitizePrivacy(raw, fallback) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const base = fallback || defaultConfig().privacy;
  const out = { ...base };
  for (const key of ['recordHistory', 'clearHistoryOnExit', 'clearCookiesOnExit', 'blockThirdPartyCookies', 'sendGpc', 'trimReferrer']) {
    if (typeof src[key] === 'boolean') out[key] = src[key];
  }
  return out;
}

function sanitizeFingerprint(raw, fallback, chromeMajor) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const base = fallback || defaultConfig().fingerprint;
  const out = { ...base, languages: Array.isArray(base.languages) ? base.languages.slice() : [], fonts: Array.isArray(base.fonts) ? base.fonts.slice() : [] };
  const platform = ['macos', 'windows', 'linux'].includes(src.platform) ? src.platform : base.platform;
  const platformChanged = platform !== base.platform;
  out.platform = platform;
  out.preset = typeof src.preset === 'string' && (src.preset === 'custom' || PRESETS.some((p) => p.id === src.preset)) ? src.preset : 'custom';
  out.timezone = canonicalTimezone(src.timezone, base.timezone);
  out.language = canonicalLocale(src.language, base.language);
  out.languages = sanitizeLanguages(src.languages !== undefined ? src.languages : base.languages, out.language);
  out.locale = canonicalLocale(src.locale, out.language);
  for (const key of ['timezoneEnabled', 'offsetEnabled', 'languageEnabled', 'localeEnabled', 'fontsEnabled', 'webglEnabled', 'hwEnabled']) {
    if (typeof src[key] === 'boolean') out[key] = src[key];
  }
  if (['block', 'proxy', 'off'].includes(src.webrtcMode)) out.webrtcMode = src.webrtcMode;
  if (src.fonts !== undefined) out.fonts = sanitizeFonts(src.fonts, platform);
  else if (platformChanged) out.fonts = PLATFORM_FONTS[platform].slice();
  out.fonts = sanitizeFonts(out.fonts, platform);
  // If the preset is unchanged but platform was switched, fonts follow the new platform.
  if (src.fonts === undefined && platformChanged) out.fonts = PLATFORM_FONTS[platform].slice();
  out.chromeMajor = undefined;
  delete out.chromeMajor;
  return out;
}

function applyPreset(fp, presetId) {
  const preset = PRESETS.find((p) => p.id === presetId);
  const out = clone(fp);
  if (!preset) {
    out.preset = 'custom';
    return out;
  }
  out.preset = preset.id;
  out.platform = preset.platform;
  out.timezone = preset.timezone;
  out.language = preset.language;
  out.languages = preset.languages.slice();
  out.locale = preset.locale;
  out.fonts = PLATFORM_FONTS[preset.platform].slice();
  return out;
}

function buildPersona(fp, chromeMajor) {
  const major = String(chromeMajor || '130');
  const full = `${major}.0.0.0`;
  const fonts = sanitizeFonts(fp.fonts, fp.platform);
  const base = {
    macos: {
      navPlatform: 'MacIntel',
      uaPlatform: 'macOS',
      platformVersion: '14.6.1',
      architecture: 'arm',
      ua: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${full} Safari/537.36`,
      webglVendor: 'Apple Inc.',
      webglRenderer: 'Apple M2',
      hardwareConcurrency: 8,
      deviceMemory: 8
    },
    windows: {
      navPlatform: 'Win32',
      uaPlatform: 'Windows',
      platformVersion: '15.0.0',
      architecture: 'x86',
      ua: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${full} Safari/537.36`,
      webglVendor: 'Google Inc. (Intel)',
      webglRenderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
      hardwareConcurrency: 8,
      deviceMemory: 8
    },
    linux: {
      navPlatform: 'Linux x86_64',
      uaPlatform: 'Linux',
      platformVersion: '6.8.0',
      architecture: 'x86',
      ua: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${full} Safari/537.36`,
      webglVendor: 'Google Inc. (Mesa)',
      webglRenderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)',
      hardwareConcurrency: 8,
      deviceMemory: 8
    }
  }[fp.platform] || null;
  const p = base || {
    navPlatform: 'Linux x86_64', uaPlatform: 'Linux', platformVersion: '6.8.0', architecture: 'x86',
    ua: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${full} Safari/537.36`,
    webglVendor: 'Google Inc. (Mesa)', webglRenderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)',
    hardwareConcurrency: 8, deviceMemory: 8
  };
  const languages = sanitizeLanguages(fp.languages, fp.language);
  const brands = [
    { brand: 'Chromium', version: major },
    { brand: 'Google Chrome', version: major },
    { brand: 'Not_A Brand', version: '24' }
  ];
  const fullVersionList = [
    { brand: 'Chromium', version: full },
    { brand: 'Google Chrome', version: full },
    { brand: 'Not_A Brand', version: '24.0.0.0' }
  ];
  return {
    ...p,
    chromeMajor: major,
    chromeFull: full,
    languages,
    acceptLanguage: buildAcceptLanguage(languages),
    fonts,
    labels: {
      platform: PLATFORM_INFO[fp.platform]?.label || fp.platform,
      platformDetail: PLATFORM_INFO[fp.platform]?.detail || fp.platform
    },
    userAgentMetadata: {
      brands,
      fullVersionList,
      platform: p.uaPlatform,
      platformVersion: p.platformVersion,
      architecture: p.architecture,
      model: '',
      mobile: false,
      bitness: '64',
      wow64: false
    }
  };
}

class ConfigStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'config.json');
    this.config = defaultConfig();
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const def = defaultConfig();
      const cfg = def;
      if (raw && typeof raw === 'object') {
        cfg.fingerprint = sanitizeFingerprint(raw.fingerprint, def.fingerprint);
        cfg.network = sanitizeNetwork(raw.network, def.network);
        cfg.privacy = sanitizePrivacy(raw.privacy, def.privacy);
        if (raw.ui && typeof raw.ui === 'object') {
          cfg.ui.panelOpen = !!raw.ui.panelOpen;
          if (typeof raw.ui.lastPanel === 'string') cfg.ui.lastPanel = raw.ui.lastPanel;
        }
      }
      this.config = cfg;
    } catch (_) {
      this.config = defaultConfig();
    }
    return this.config;
  }

  save() {
    try {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.config, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[veil] failed to save config:', err.message);
    }
  }

  updateFingerprint(raw) {
    const prev = this.config.fingerprint;
    this.config.fingerprint = sanitizeFingerprint(raw, prev);
    this.save();
    return this.config.fingerprint;
  }

  updateNetwork(raw) {
    const prev = this.config.network;
    this.config.network = sanitizeNetwork(raw, prev);
    this.save();
    return this.config.network;
  }

  updatePrivacy(raw) {
    this.config.privacy = sanitizePrivacy(raw, this.config.privacy);
    this.save();
    return this.config.privacy;
  }

  updateUi(patch) {
    this.config.ui = { ...this.config.ui, ...patch };
    this.save();
  }

  reset() {
    const keepUi = { ...this.config.ui };
    this.config = defaultConfig();
    this.config.ui = keepUi;
    this.save();
  }
}

module.exports = {
  PLATFORM_FONTS,
  PLATFORM_INFO,
  PRESETS,
  TIMEZONE_GROUPS,
  LANGUAGES,
  CN_TIMEZONES,
  GREATER_CN_TIMEZONES,
  defaultConfig,
  clone,
  canonicalLocale,
  canonicalTimezone,
  sanitizeLanguages,
  buildAcceptLanguage,
  sanitizeFonts,
  sanitizeFingerprint,
  sanitizeNetwork,
  sanitizePrivacy,
  applyPreset,
  buildPersona,
  ConfigStore
};
