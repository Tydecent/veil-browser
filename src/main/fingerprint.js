'use strict';

const { buildPersona } = require('./config');

/**
 * Builds the JavaScript that is injected into the main world of every frame
 * before any page script runs (via CDP Page.addScriptToEvaluateOnNewDocument).
 * Native engine-level overrides (timezone, locale, UA client hints, HTTP
 * Accept-Language) are applied separately with CDP Emulation/Network commands.
 */
function buildInjectionScript(fp, persona, systemTimezone, options) {
  const opts = options || {};
  const cfg = {
    offsetTimezone: fp.offsetEnabled ? fp.timezone : null,
    language: fp.languageEnabled ? fp.language : null,
    languages: fp.languageEnabled ? persona.languages.slice() : null,
    platform: persona.navPlatform,
    userAgent: persona.ua,
    vendor: 'Google Inc.',
    appVersion: persona.ua.replace(/^Mozilla\//, ''),
    fontsEnabled: !!fp.fontsEnabled,
    fonts: persona.fonts.slice(),
    webrtcMode: fp.webrtcMode,
    webglEnabled: !!fp.webglEnabled,
    webglVendor: persona.webglVendor,
    webglRenderer: persona.webglRenderer,
    hwEnabled: !!fp.hwEnabled,
    hardwareConcurrency: persona.hardwareConcurrency,
    deviceMemory: persona.deviceMemory,
    systemTimezone: systemTimezone || '',
    gpc: !!opts.gpc
  };

  return `(() => {
  'use strict';
  const CFG = ${JSON.stringify(cfg)};
  try { window.__veilFx = '1.2.0'; } catch (e) {}
  try {
    const nativeToString = Function.prototype.toString;
    const masked = new WeakMap();
    const mark = (fn, text) => { try { masked.set(fn, text); } catch (e) {} return fn; };
    let toStringProxy;
    try {
      toStringProxy = new Proxy(nativeToString, {
        apply(target, thisArg, args) {
          if (masked.has(thisArg)) return masked.get(thisArg);
          return Reflect.apply(target, thisArg, args);
        }
      });
      Object.defineProperty(Function.prototype, 'toString', {
        value: toStringProxy, writable: true, enumerable: false, configurable: true
      });
    } catch (e) {}

    function constantGetter(proto, prop, value, enumerable) {
      try {
        const holder = { get [prop]() { return value; } };
        const getter = Object.getOwnPropertyDescriptor(holder, prop).get;
        mark(getter, 'function get ' + prop + '() { [native code] }');
        Object.defineProperty(proto, prop, {
          get: getter, set: undefined, enumerable: enumerable !== false, configurable: true
        });
      } catch (e) {}
    }

    // ---- Navigator identity (UA / platform / vendor / hardware) ----
    try {
      constantGetter(Navigator.prototype, 'userAgent', CFG.userAgent, true);
      constantGetter(Navigator.prototype, 'appVersion', CFG.appVersion, true);
      constantGetter(Navigator.prototype, 'platform', CFG.platform, true);
      constantGetter(Navigator.prototype, 'vendor', CFG.vendor, true);
    } catch (e) {}
    if (CFG.hwEnabled) {
      try {
        constantGetter(Navigator.prototype, 'hardwareConcurrency', CFG.hardwareConcurrency, true);
        constantGetter(Navigator.prototype, 'deviceMemory', CFG.deviceMemory, true);
      } catch (e) {}
    }

    // ---- Language ----
    if (CFG.language) {
      try {
        const LANGS = Object.freeze(CFG.languages.slice());
        constantGetter(Navigator.prototype, 'language', CFG.language, true);
        constantGetter(Navigator.prototype, 'languages', LANGS, true);
      } catch (e) {}
    }

    // ---- Privacy signals (DNT / Global Privacy Control) ----
    if (CFG.gpc) {
      try {
        constantGetter(Navigator.prototype, 'globalPrivacyControl', true, true);
        constantGetter(Navigator.prototype, 'doNotTrack', '1', true);
      } catch (e) {}
    }

    // ---- getTimezoneOffset() (DST-correct offset for the selected IANA zone) ----
    if (CFG.offsetTimezone) {
      try {
        const tz = CFG.offsetTimezone;
        const dtf = new Intl.DateTimeFormat('en-US', {
          timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
        const origOffset = Date.prototype.getTimezoneOffset;
        const patchedOffset = function getTimezoneOffset() {
          if (!(this instanceof Date)) return origOffset.call(this);
          const t = this.getTime();
          if (!Number.isFinite(t)) return NaN;
          let y = 0, mo = 1, d = 1, h = 0, mi = 0, s = 0;
          const parts = dtf.formatToParts(this);
          for (let i = 0; i < parts.length; i++) {
            const p = parts[i];
            if (p.type === 'year') y = +p.value;
            else if (p.type === 'month') mo = +p.value;
            else if (p.type === 'day') d = +p.value;
            else if (p.type === 'hour') h = +p.value % 24;
            else if (p.type === 'minute') mi = +p.value;
            else if (p.type === 'second') s = +p.value;
          }
          const localAsUtc = Date.UTC(y, mo - 1, d, h, mi, s);
          const utcFloor = Math.floor(t / 1000) * 1000;
          return Math.round((utcFloor - localAsUtc) / 60000);
        };
        mark(patchedOffset, 'function getTimezoneOffset() { [native code] }');
        Object.defineProperty(Date.prototype, 'getTimezoneOffset', {
          value: patchedOffset, writable: true, enumerable: false, configurable: true
        });
      } catch (e) {}
    }

    // ---- Installed fonts: neutralise canvas probes + spoof enumeration ----
    if (CFG.fontsEnabled) {
      try {
        const FONT_RE = /^(.*?)(\\d*\\.?\\d+(?:px|pt|pc|em|rem|ex|ch|vw|vh|vmin|vmax|cm|mm|in|q|%))(?:\\s*\\/\\s*([^\\s]+))?\\s+(.+)$/i;
        const GENERICS = ['monospace', 'serif', 'sans-serif', 'cursive', 'fantasy', 'system-ui', 'ui-monospace', 'ui-sans-serif', 'ui-serif', 'ui-rounded', 'emoji', 'math'];
        const GENERIC_SET = new Set(GENERICS);
        function pickGeneric(families) {
          const tokens = String(families).toLowerCase().split(',').map((x) => x.trim().replace(/^['"]|['"]$/g, ''));
          for (let i = 0; i < tokens.length; i++) if (GENERIC_SET.has(tokens[i])) return tokens[i];
          return 'sans-serif';
        }
        function sanitizeFont(value) {
          const str = String(value == null ? '' : value).trim();
          if (!str) return str;
          if (/^(?:caption|icon|menu|message-box|small-caption|status-bar)$/i.test(str)) return str;
          const m = FONT_RE.exec(str);
          if (!m) return str;
          const prefix = m[1].replace(/\\s+/g, ' ').trim();
          return (prefix ? prefix + ' ' : '') + m[2] + (m[3] ? '/' + m[3] : '') + ' ' + pickGeneric(m[4]);
        }
        function patchCanvasFont(proto) {
          if (!proto) return;
          const desc = Object.getOwnPropertyDescriptor(proto, 'font');
          if (!desc || !desc.get || !desc.set) return;
          try { window.__veilFonts = (window.__veilFonts || 0) + 1; } catch (e) {}
          const nativeGet = desc.get, nativeSet = desc.set;
          const setterHolder = { set font(v) { nativeSet.call(this, sanitizeFont(v)); } };
          const getterHolder = { get font() { return nativeGet.call(this); } };
          const setter = Object.getOwnPropertyDescriptor(setterHolder, 'font').set;
          const getter = Object.getOwnPropertyDescriptor(getterHolder, 'font').get;
          mark(setter, 'function set font() { [native code] }');
          mark(getter, 'function get font() { [native code] }');
          Object.defineProperty(proto, 'font', {
            get: getter, set: setter, enumerable: desc.enumerable, configurable: true
          });
        }
        if (typeof CanvasRenderingContext2D !== 'undefined') patchCanvasFont(CanvasRenderingContext2D.prototype);
        if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') patchCanvasFont(OffscreenCanvasRenderingContext2D.prototype);

        function familyFromFont(font) {
          const m = FONT_RE.exec(String(font || '').trim());
          if (!m) return '';
          return m[4].split(',')[0].trim().replace(/^['"]|['"]$/g, '');
        }
        const allowedLower = new Set(CFG.fonts.map((x) => String(x).toLowerCase()));
        if (typeof FontFaceSet !== 'undefined' && FontFaceSet.prototype.check) {
          const origCheck = FontFaceSet.prototype.check;
          const patchedCheck = function check(font, text) {
            let family = '';
            try { family = familyFromFont(font); } catch (e) {}
            const low = family.toLowerCase();
            if (!family || GENERIC_SET.has(low)) return origCheck.apply(this, arguments);
            if (!allowedLower.has(low)) {
              let loadedWebFont = false;
              try {
                const faces = Array.from(this);
                for (let i = 0; i < faces.length; i++) {
                  const f = faces[i];
                  if (f && f.status === 'loaded' && String(f.family || '').replace(/^['"]|['"]$/g, '').toLowerCase() === low) {
                    loadedWebFont = true; break;
                  }
                }
              } catch (e) {}
              if (!loadedWebFont) return false;
            }
            try { return origCheck.apply(this, arguments); } catch (e) { return false; }
          };
          mark(patchedCheck, 'function check() { [native code] }');
          Object.defineProperty(FontFaceSet.prototype, 'check', {
            value: patchedCheck, writable: true, enumerable: true, configurable: true
          });
        }
        const decoyLocalFonts = CFG.fonts.map((family) => {
          const postscript = String(family).replace(/\\s+/g, '') + '-Regular';
          return {
            family: family, fullName: family, postscriptName: postscript, style: 'Regular',
            blob: () => Promise.resolve(new Blob([]))
          };
        });
        const patchedQueryLocalFonts = function queryLocalFonts() {
          return Promise.resolve(decoyLocalFonts.map((f) => ({ ...f })));
        };
        mark(patchedQueryLocalFonts, 'function queryLocalFonts() { [native code] }');
        try {
          Object.defineProperty(Navigator.prototype, 'queryLocalFonts', {
            value: patchedQueryLocalFonts, writable: true, enumerable: true, configurable: true
          });
        } catch (e) {}
      } catch (e) {}
    }

    // ---- WebRTC ----
    if (CFG.webrtcMode === 'block') {
      try {
        const NativeRTC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
        const blockedRTC = function RTCPeerConnection() {
          throw new DOMException('WebRTC is disabled by Veil privacy protection', 'NotSupportedError');
        };
        if (NativeRTC) {
          try { Object.setPrototypeOf(blockedRTC, NativeRTC); } catch (e) {}
          try { blockedRTC.prototype = NativeRTC.prototype; } catch (e) {}
        }
        mark(blockedRTC, 'function RTCPeerConnection() { [native code] }');
        for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
          try {
            Object.defineProperty(window, name, {
              value: blockedRTC, writable: true, enumerable: false, configurable: true
            });
          } catch (e) {}
        }
        if (typeof MediaDevices !== 'undefined' && MediaDevices.prototype) {
          const deny = function () {
            return Promise.reject(new DOMException('Media devices are blocked by Veil privacy protection', 'NotAllowedError'));
          };
          const denyGUM = function getUserMedia() { return deny(); };
          const denyGDM = function getDisplayMedia() { return deny(); };
          const emptyEnum = function enumerateDevices() { return Promise.resolve([]); };
          mark(denyGUM, 'function getUserMedia() { [native code] }');
          mark(denyGDM, 'function getDisplayMedia() { [native code] }');
          mark(emptyEnum, 'function enumerateDevices() { [native code] }');
          for (const [name, fn] of [['getUserMedia', denyGUM], ['getDisplayMedia', denyGDM], ['enumerateDevices', emptyEnum]]) {
            try { Object.defineProperty(MediaDevices.prototype, name, { value: fn, writable: true, enumerable: true, configurable: true }); } catch (e) {}
          }
        }
      } catch (e) {}
    }

    // ---- WebGL vendor / renderer ----
    if (CFG.webglEnabled) {
      try {
        const patchGL = (proto) => {
          if (!proto || !proto.getParameter) return;
          const origGetParameter = proto.getParameter;
          const patched = function getParameter(pname) {
            if (pname === 37445) return CFG.webglVendor;
            if (pname === 37446) return CFG.webglRenderer;
            return origGetParameter.apply(this, arguments);
          };
          mark(patched, 'function getParameter() { [native code] }');
          Object.defineProperty(proto, 'getParameter', {
            value: patched, writable: true, enumerable: true, configurable: true
          });
        };
        if (typeof WebGLRenderingContext !== 'undefined') patchGL(WebGLRenderingContext.prototype);
        if (typeof WebGL2RenderingContext !== 'undefined') patchGL(WebGL2RenderingContext.prototype);
      } catch (e) {}
    }
  } catch (e) {}
})();`;
}

function buildCdpPayload(fp, persona) {
  const payload = {
    userAgent: persona.ua,
    platform: persona.navPlatform,
    userAgentMetadata: persona.userAgentMetadata,
    acceptLanguage: fp.languageEnabled ? persona.languages.join(',') : ''
  };
  return payload;
}

function computeUserAgentOverride(fp, chromeMajor) {
  const persona = buildPersona(fp, chromeMajor);
  return buildCdpPayload(fp, persona);
}

module.exports = { buildInjectionScript, buildPersona, computeUserAgentOverride };
