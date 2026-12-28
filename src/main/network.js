'use strict';

const http = require('http');
const https = require('https');
const net = require('net');
const dns = require('dns');
const crypto = require('crypto');
const { URL, domainToASCII } = require('url');
const dnsPacket = require('dns-packet');
const ipCodec = require('@leichtgewicht/ip-codec');

const DOH_PROVIDERS = {
  cloudflare: {
    id: 'cloudflare', label: 'Cloudflare 1.1.1.1', host: 'cloudflare-dns.com', path: '/dns-query',
    ips: ['1.1.1.1', '1.0.0.1'], foreign: true
  },
  google: {
    id: 'google', label: 'Google 8.8.8.8', host: 'dns.google', path: '/dns-query',
    ips: ['8.8.8.8', '8.8.4.4'], foreign: true
  },
  quad9: {
    id: 'quad9', label: 'Quad9 9.9.9.9', host: 'dns.quad9.net', path: '/dns-query',
    ips: ['9.9.9.9', '149.112.112.112'], foreign: true
  },
  alidns: {
    id: 'alidns', label: 'AliDNS 223.5.5.5', host: 'dns.alidns.com', path: '/dns-query',
    ips: ['223.5.5.5', '223.6.6.6'], foreign: false
  }
};
const FOREIGN_ORDER = ['cloudflare', 'google', 'quad9'];

function timeoutError(message) {
  const err = new Error(message);
  err.code = 'VEIL_TIMEOUT';
  return err;
}

function parseAuthority(authority, defaultPort) {
  const input = String(authority || '').trim();
  let host = '';
  let port = defaultPort;
  let m = /^\[([^\]]+)\](?::(\d+))?$/.exec(input);
  if (m) {
    host = m[1];
    if (m[2]) port = Number(m[2]);
  } else {
    m = /^([^:]+)(?::(\d+))?$/.exec(input);
    if (!m) throw new Error('无效的目标地址');
    host = m[1];
    if (m[2]) port = Number(m[2]);
  }
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('无效的目标端口');
  return { host, port };
}

function socksReplyText(code) {
  const map = {
    1: 'SOCKS5 代理服务器内部错误', 2: 'SOCKS5 规则不允许该连接', 3: 'SOCKS5 网络不可达',
    4: 'SOCKS5 主机不可达', 5: 'SOCKS5 连接被拒绝', 6: 'SOCKS5 TTL 过期',
    7: 'SOCKS5 不支持该命令', 8: 'SOCKS5 不支持该地址类型'
  };
  return map[code] || `SOCKS5 代理返回错误 ${code}`;
}

function connectSocket(host, port, timeoutMs = 6500) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(timeoutError('连接超时'));
    }, timeoutMs);
    const onError = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    };
    socket.once('error', onError);
    socket.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeListener('error', onError);
      socket.setNoDelay(true);
      resolve(socket);
    });
  });
}

function socks5Connect(up, targetHost, targetPort, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: up.host, port: up.port });
    let state = 'connecting';
    let buf = Buffer.alloc(0);
    let settled = false;
    const timer = setTimeout(() => fail(new Error('SOCKS5 代理连接超时')), timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.destroy();
      reject(err);
    };
    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.pause();
      if (buf.length) socket.unshift(buf);
      socket.setNoDelay(true);
      resolve(socket);
    };
    const onError = (err) => fail(new Error(`无法连接 SOCKS5 代理：${err.message}`));
    const onClose = () => fail(new Error('SOCKS5 代理提前关闭了连接'));

    const sendConnect = () => {
      const asciiHost = net.isIP(targetHost) ? targetHost : (domainToASCII(targetHost) || targetHost);
      let addrPart;
      let atyp;
      if (net.isIP(asciiHost)) {
        const bytes = Buffer.from(ipCodec.encode(asciiHost));
        atyp = bytes.length === 4 ? 0x01 : 0x04;
        addrPart = bytes;
      } else {
        const domain = Buffer.from(asciiHost, 'utf8');
        if (domain.length > 255) return fail(new Error('目标主机名超过 SOCKS5 限制'));
        atyp = 0x03;
        addrPart = Buffer.concat([Buffer.from([domain.length]), domain]);
      }
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(targetPort, 0);
      state = 'connectReply';
      socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, atyp]), addrPart, portBuf]));
    };

    const sendAuth = () => {
      const user = Buffer.from(up.user || '', 'utf8');
      const pass = Buffer.from(up.pass || '', 'utf8');
      state = 'authReply';
      socket.write(Buffer.concat([Buffer.from([0x01, user.length]), user, Buffer.from([pass.length]), pass]));
    };

    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (state === 'greetReply') {
          if (buf.length < 2) return;
          if (buf[0] !== 0x05) return fail(new Error('无效的 SOCKS5 代理响应'));
          const method = buf[1];
          buf = buf.subarray(2);
          if (method === 0x00) {
            sendConnect();
            if (!buf.length) return;
            continue;
          }
          if (method === 0x02) {
            if (!up.user && !up.pass) return fail(new Error('SOCKS5 代理要求用户名密码认证'));
            sendAuth();
            if (!buf.length) return;
            continue;
          }
          return fail(new Error('SOCKS5 代理没有可用的认证方式'));
        }
        if (state === 'authReply') {
          if (buf.length < 2) return;
          if (buf[0] !== 0x01 || buf[1] !== 0x00) return fail(new Error('SOCKS5 代理用户名或密码错误'));
          buf = buf.subarray(2);
          sendConnect();
          if (!buf.length) return;
          continue;
        }
        if (state === 'connectReply') {
          if (buf.length < 4) return;
          if (buf[0] !== 0x05) return fail(new Error('无效的 SOCKS5 代理响应'));
          const rep = buf[1];
          if (rep !== 0x00) return fail(new Error(socksReplyText(rep)));
          const atyp = buf[3];
          let need;
          if (atyp === 0x01) need = 4 + 4 + 2;
          else if (atyp === 0x04) need = 4 + 16 + 2;
          else if (atyp === 0x03) {
            if (buf.length < 5) return;
            need = 4 + 1 + buf[4] + 2;
          } else {
            return fail(new Error('SOCKS5 代理返回了未知地址类型'));
          }
          if (buf.length < need) return;
          buf = buf.subarray(need);
          return succeed();
        }
        return;
      }
    };

    socket.once('connect', () => {
      state = 'greetReply';
      const methods = (up.user || up.pass) ? [0x00, 0x02] : [0x00];
      socket.write(Buffer.from([0x05, methods.length, ...methods]));
    });
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
  });
}

function httpProxyConnect(up, targetHost, targetPort, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: up.host, port: up.port });
    let buf = Buffer.alloc(0);
    let settled = false;
    const timer = setTimeout(() => fail(new Error('HTTP 代理连接超时')), timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.destroy();
      reject(err);
    };
    const succeed = (rest) => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.pause();
      if (rest && rest.length) socket.unshift(rest);
      socket.setNoDelay(true);
      resolve(socket);
    };
    const onError = (err) => fail(new Error(`无法连接上游 HTTP 代理：${err.message}`));
    const onClose = () => fail(new Error('上游 HTTP 代理提前关闭了连接'));

    socket.once('connect', () => {
      const authority = net.isIPv6(targetHost) ? `[${targetHost}]:${targetPort}` : `${targetHost}:${targetPort}`;
      let request = `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\nProxy-Connection: keep-alive\r\n`;
      if (up.user || up.pass) {
        request += `Proxy-Authorization: Basic ${Buffer.from(`${up.user || ''}:${up.pass || ''}`).toString('base64')}\r\n`;
      }
      request += '\r\n';
      socket.write(request);
    });
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const idx = buf.indexOf('\r\n\r\n');
      if (idx === -1) {
        if (buf.length > 32768) fail(new Error('上游 HTTP 代理响应头过大'));
        return;
      }
      const header = buf.subarray(0, idx).toString('latin1');
      const rest = buf.subarray(idx + 4);
      const line = header.split('\r\n')[0] || '';
      const m = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(line);
      if (!m) return fail(new Error('无效的上游 HTTP 代理响应'));
      const code = Number(m[1]);
      if (code < 200 || code >= 300) {
        return fail(new Error(code === 407 ? '上游 HTTP 代理认证失败' : `上游 HTTP 代理返回状态 ${code}`));
      }
      succeed(rest);
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
  });
}

function systemLookup(host) {
  return new Promise((resolve, reject) => {
    dns.lookup(host, { all: true, verbatim: true }, (err, addresses) => {
      if (err) return reject(err);
      const ips = (addresses || []).map((a) => ({ address: a.address, family: a.family }));
      ips.sort((a, b) => a.family - b.family);
      if (!ips.length) return reject(new Error('系统 DNS 未返回地址'));
      resolve({ ips, ttl: 60 });
    });
  });
}

function decodeDohBody(buffer, type) {
  let decoded;
  try {
    decoded = dnsPacket.decode(buffer);
  } catch (err) {
    throw new Error('DoH 响应不是有效的 DNS 报文');
  }
  if (decoded.rcode && decoded.rcode !== 'NOERROR') {
    const err = new Error(decoded.rcode === 'NXDOMAIN' ? '域名不存在 (NXDOMAIN)' : `DNS 解析失败 (${decoded.rcode})`);
    err.code = decoded.rcode;
    err.dnsAnswer = true;
    throw err;
  }
  const ips = [];
  let ttl = Infinity;
  for (const ans of decoded.answers || []) {
    if (ans.type === type && typeof ans.data === 'string') {
      if (!ips.includes(ans.data)) ips.push(ans.data);
      if (typeof ans.ttl === 'number') ttl = Math.min(ttl, ans.ttl);
    }
  }
  return { ips, ttl: Number.isFinite(ttl) ? ttl : 60 };
}

function httpsPost(options, body, timeoutMs, redirects = 0) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const req = https.request(options, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 2) {
        res.resume();
        let next;
        try {
          next = new URL(res.headers.location, `https://${options.headers.Host || options.host}${options.path || '/'}`);
        } catch (e) {
          return finish(new Error('DoH 重定向地址无效'));
        }
        if (next.protocol !== 'https:') return finish(new Error('DoH 重定向必须保持 HTTPS'));
        const nextOpts = {
          ...options, host: next.hostname, servername: next.hostname,
          port: next.port || 443, path: next.pathname + next.search,
          headers: { ...options.headers, Host: next.host }
        };
        httpsPost(nextOpts, body, timeoutMs, redirects + 1).then(resolve, reject);
        return finish(null, true);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return finish(new Error(`DoH 服务器返回 HTTP ${res.statusCode}`));
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > 65536) {
          req.destroy();
          finish(new Error('DoH 响应过大'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => finish(null, false, Buffer.concat(chunks)));
      res.on('error', (e) => finish(e));
    });
    function finish(err, ignore, data) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (ignore) return;
      if (err) reject(err); else resolve(data);
    }
    const timer = setTimeout(() => {
      req.destroy();
      finish(timeoutError('DoH 请求超时'));
    }, timeoutMs);
    req.on('error', (err) => finish(err));
    req.end(body);
  });
}

function resolveProviderDef(netCfg) {
  const id = netCfg.dohProvider;
  if (id === 'custom') {
    let url;
    try { url = new URL(netCfg.dohCustom || ''); } catch (e) { throw new Error('自定义 DoH 地址无效'); }
    if (url.protocol !== 'https:') throw new Error('自定义 DoH 必须使用 HTTPS');
    if (url.username || url.password) throw new Error('自定义 DoH 地址不能包含账号密码');
    return {
      id: 'custom', custom: true, label: `自定义 DoH（${url.hostname}）`, foreign: true,
      url: url.toString(), host: url.hostname, port: url.port || 443, path: url.pathname + url.search,
      hostHeader: url.host, ips: null
    };
  }
  const def = DOH_PROVIDERS[id];
  if (!def) throw new Error('未知的 DoH 解析器');
  return { ...def, custom: false, port: 443, hostHeader: def.host };
}

async function queryDohOnce(def, queryBuf, timeoutMs) {
  const headers = {
    'Content-Type': 'application/dns-message',
    'Accept': 'application/dns-message',
    'Content-Length': queryBuf.length,
    'Host': def.hostHeader || def.host
  };
  if (!def.custom) {
    const ips = def.ips.slice();
    if (def.lastGoodIp && ips.includes(def.lastGoodIp)) {
      ips.splice(ips.indexOf(def.lastGoodIp), 1);
      ips.unshift(def.lastGoodIp);
    }
    const attempts = ips.map((ip) => httpsPost({
      host: ip, servername: def.host, port: 443, path: def.path, method: 'POST', headers, rejectUnauthorized: true
    }, queryBuf, timeoutMs).then((body) => {
      def.lastGoodIp = ip;
      return body;
    }));
    try {
      return await Promise.any(attempts);
    } catch (err) {
      const first = err && err.errors && err.errors[0] ? err.errors[0] : err;
      throw first || new Error('DoH 请求失败');
    }
  }
  return httpsPost({
    host: def.host, servername: net.isIP(def.host) ? undefined : def.host, port: def.port,
    path: def.path, method: 'POST', headers, rejectUnauthorized: true
  }, queryBuf, timeoutMs);
}

async function queryDoh(def, name, type, timeoutMs = 1800) {
  const query = dnsPacket.encode({
    type: 'query',
    id: crypto.randomInt(0, 65536),
    flags: 0x0100,
    questions: [{ type, name }]
  });
  const body = await queryDohOnce(def, query, timeoutMs);
  return decodeDohBody(body, type);
}

async function queryProviderBoth(def, name, timeoutMs = 1800) {
  const [aRes, aaaaRes] = await Promise.allSettled([
    queryDoh(def, name, 'A', timeoutMs),
    queryDoh(def, name, 'AAAA', timeoutMs)
  ]);
  const ips = [];
  let ttl = Infinity;
  for (const res of [aRes, aaaaRes]) {
    if (res.status === 'fulfilled') {
      for (const ip of res.value.ips) if (!ips.includes(ip)) ips.push(ip);
      if (typeof res.value.ttl === 'number') ttl = Math.min(ttl, res.value.ttl);
    }
  }
  if (!ips.length) {
    const answered = aRes.status === 'fulfilled' || aaaaRes.status === 'fulfilled';
    if (answered) {
      const err = new Error('域名没有 A / AAAA 记录');
      err.code = 'NODATA';
      err.dnsAnswer = true;
      throw err;
    }
    const err = (aRes.status === 'rejected' && aRes.reason) || (aaaaRes.status === 'rejected' && aaaaRes.reason) || new Error('DoH 未返回记录');
    throw err;
  }
  return { ips, ttl: Number.isFinite(ttl) ? ttl : 60 };
}

function raceProviders(defs, name, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!defs.length) return reject(new Error('没有可用的 DoH 解析器'));
    let pending = defs.length;
    let settled = false;
    let transportErr = null;
    let answerErr = null;
    for (const def of defs) {
      queryProviderBoth(def, name, timeoutMs).then((result) => {
        if (settled) return;
        settled = true;
        resolve({ def, result });
      }).catch((err) => {
        if (err && err.dnsAnswer) { if (!answerErr) answerErr = err; }
        else if (!transportErr) transportErr = err;
        pending -= 1;
        if (!pending && !settled) {
          settled = true;
          reject(transportErr || answerErr || new Error('DoH 解析失败'));
        }
      });
    }
  });
}

class NetworkController {
  constructor(options = {}) {
    this.getNetwork = options.getNetwork || (() => ({}));
    this.onStatus = options.onStatus || (() => {});
    this.server = null;
    this.port = 0;
    this.sockets = new Set();
    this.cache = new Map();
    this.chosen = null;
    this.status = null;
    this.lastStatusKey = '';
    this.lastSystemError = null;
  }

  currentUpstream() {
    const n = this.getNetwork() || {};
    if ((n.proxyMode === 'socks5' || n.proxyMode === 'http') && n.proxyHost && Number(n.proxyPort) > 0) {
      return {
        type: n.proxyMode, host: n.proxyHost, port: Number(n.proxyPort),
        user: n.proxyUser || '', pass: n.proxyPass || ''
      };
    }
    return null;
  }

  setStatus(status) {
    const enriched = { ...status, updatedAt: Date.now() };
    const key = [status.mode, status.provider, status.healthy, status.secure, status.foreign,
      status.fallback, status.upstream ? 'up' : '', status.upstream ? `${status.label}` : status.label, status.message].join('|');
    if (key === this.lastStatusKey) {
      this.status = enriched;
      return;
    }
    this.lastStatusKey = key;
    this.status = enriched;
    try { this.onStatus(this.status); } catch (_) {}
  }

  upstreamStatus(up) {
    return {
      mode: (this.getNetwork() || {}).dnsMode || 'smart', upstream: true, healthy: true, secure: true,
      foreign: null, fallback: false, provider: 'upstream',
      label: `${up.type.toUpperCase()} ${up.host}:${up.port}`,
      message: '目标域名由上游代理远程解析，不经过本机 DNS'
    };
  }

  systemStatus(fallback) {
    return {
      mode: (this.getNetwork() || {}).dnsMode || 'system', upstream: false, healthy: true, secure: false,
      foreign: false, fallback: !!fallback, provider: 'system',
      label: fallback ? '系统 DNS（回退）' : '系统 DNS',
      message: fallback ? 'DoH 不可达，已回退至系统 DNS（存在区域泄漏风险）' : '使用系统 DNS 解析（不防区域泄漏）'
    };
  }

  failureStatus(err) {
    return {
      mode: (this.getNetwork() || {}).dnsMode || 'secure', upstream: false, healthy: false, secure: false,
      foreign: null, fallback: false, provider: null, label: 'DoH 不可用',
      message: `严格 DoH 解析失败：${err && err.message ? err.message : '解析器不可达'}`
    };
  }

  refreshStatus() {
    this.cache.clear();
    this.chosen = null;
    this.lastStatusKey = '';
    this.lastSystemError = null;
    const n = this.getNetwork() || {};
    const up = this.currentUpstream();
    if (up) return this.setStatus(this.upstreamStatus(up));
    if (n.dnsMode === 'system') return this.setStatus(this.systemStatus(false));
    return this.setStatus({
      mode: n.dnsMode, upstream: false, healthy: true, secure: true, foreign: null, fallback: false,
      pending: true, provider: 'pending', label: '等待首次解析',
      message: '配置已更新，将在下一次域名解析时验证 DoH 可用性'
    });
  }

  getStatus() {
    return this.status;
  }

  invalidate() {
    this.refreshStatus();
  }

  async resolve(host) {
    const name = String(host || '').replace(/^\[|\]$/g, '');
    const literalFamily = net.isIP(name);
    if (literalFamily) return { ips: [{ address: name, family: literalFamily }], ttl: 3600, literal: true };

    const up = this.currentUpstream();
    if (up) {
      this.setStatus(this.upstreamStatus(up));
      return { ips: null, ttl: 0, viaUpstream: true };
    }

    const n = this.getNetwork() || {};
    const mode = n.dnsMode || 'smart';
    if (mode === 'system') {
      const result = await systemLookup(name);
      this.setStatus(this.systemStatus(false));
      return result;
    }

    const now = Date.now();
    const cacheKey = name.toLowerCase();
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > now) return cached;

    const result = await this.resolveViaDoh(name, mode, n);
    const normalizedIps = (result.ips || []).map((ip) => {
      if (typeof ip === 'string') return { address: ip, family: net.isIP(ip) || 4 };
      return ip;
    }).filter((ip) => ip && ip.address);
    if (!normalizedIps.length) throw new Error('DoH 未返回可用地址');
    const ttlRaw = Math.max(20, Math.min(600, result.ttl || 60));
    const entry = { ips: normalizedIps, ttl: ttlRaw, expiresAt: Date.now() + ttlRaw * 1000 };
    this.cache.set(cacheKey, entry);
    if (this.cache.size > 800) {
      for (const [key, val] of this.cache) {
        if (val.expiresAt <= now) this.cache.delete(key);
        if (this.cache.size <= 600) break;
      }
    }
    return entry;
  }

  async resolveViaDoh(name, mode, netCfg) {
    const providerId = netCfg.dohProvider || 'auto';
    const custom = netCfg.dohCustom || '';
    const now = Date.now();
    if (this.chosen && this.chosen.expiresAt > now && this.chosen.providerId === providerId && this.chosen.custom === custom && this.chosen.mode === mode) {
      try {
        const result = await queryProviderBoth(this.chosen.def, name, 2200);
        this.emitProviderStatus(this.chosen.def, this.chosen.fallback, this.chosen.viaSystem ? 'system' : null, mode);
        return result;
      } catch (err) {
        if (err && err.dnsAnswer) throw err;
        this.chosen = null;
      }
    }

    let explicitDef = null;
    if (providerId !== 'auto') explicitDef = resolveProviderDef(netCfg);

    // Explicit provider, strict mode: no fallback at all.
    if (explicitDef && mode === 'secure') {
      try {
        const result = await queryProviderBoth(explicitDef, name, 2400);
        this.chosen = { def: explicitDef, providerId, custom, mode, fallback: false, expiresAt: now + 300000 };
        this.emitProviderStatus(explicitDef, false, null, mode);
        return result;
      } catch (err) {
        if (!err || !err.dnsAnswer) this.setStatus(this.failureStatus(err));
        throw err;
      }
    }

    // Explicit provider, smart mode: try it first, then race alternatives.
    if (explicitDef) {
      try {
        const result = await queryProviderBoth(explicitDef, name, 2200);
        this.chosen = { def: explicitDef, providerId, custom, mode, fallback: false, expiresAt: now + 300000 };
        this.emitProviderStatus(explicitDef, false, null, mode);
        return result;
      } catch (_) {
        const alternatives = [];
        for (const id of FOREIGN_ORDER) {
          if (id !== explicitDef.id) alternatives.push(resolveProviderDef({ ...netCfg, dohProvider: id }));
        }
        if (explicitDef.id !== 'alidns') alternatives.push(resolveProviderDef({ ...netCfg, dohProvider: 'alidns' }));
        return this.raceAlternatives(alternatives, name, mode, netCfg);
      }
    }

    // Auto provider selection.
    const foreignDefs = FOREIGN_ORDER.map((id) => resolveProviderDef({ ...netCfg, dohProvider: id }));
    if (mode === 'secure') {
      try {
        const { def, result } = await raceProviders(foreignDefs, name, 1900);
        this.chosen = { def, providerId, custom, mode, fallback: false, expiresAt: now + 600000 };
        this.emitProviderStatus(def, false, null, mode);
        return result;
      } catch (err) {
        if (!err || !err.dnsAnswer) this.setStatus(this.failureStatus(err));
        throw err;
      }
    }

    // Smart + auto: race foreign DoH providers, then AliDNS, then system DNS.
    try {
      const { def, result } = await raceProviders(foreignDefs, name, 1900);
      this.chosen = { def, providerId, custom, mode, fallback: false, expiresAt: now + 600000 };
      this.emitProviderStatus(def, false, null, mode);
      return result;
    } catch (_) {}
    return this.raceAlternatives([resolveProviderDef({ ...netCfg, dohProvider: 'alidns' })], name, mode, netCfg, true);
  }

  async raceAlternatives(defs, name, mode, netCfg, allowSystem = true) {
    const now = Date.now();
    if (defs.length) {
      try {
        const { def, result } = await raceProviders(defs, name, 2000);
        const fallback = !def.foreign;
        this.chosen = { def, providerId: netCfg.dohProvider || 'auto', custom: netCfg.dohCustom || '', mode, fallback, expiresAt: now + 180000 };
        this.emitProviderStatus(def, fallback, null, mode);
        return result;
      } catch (err) {
        if (err && err.dnsAnswer) throw err;
      }
    }
    if (allowSystem && mode !== 'secure') {
      try {
        const result = await systemLookup(name);
        this.setStatus(this.systemStatus(true));
        return result;
      } catch (err) {
        // A failed lookup can simply mean the name itself does not resolve; keep the
        // last healthy resolver status unless we were in strict mode.
        this.lastSystemError = err;
        if (mode === 'secure') this.setStatus(this.failureStatus(err));
        throw err;
      }
    }
    const err = new Error('所有 DoH 解析器均不可达');
    if (mode === 'secure') this.setStatus(this.failureStatus(err));
    throw err;
  }

  emitProviderStatus(def, fallback, viaSystem, mode) {
    if (viaSystem) {
      this.setStatus(this.systemStatus(true));
      return;
    }
    if (fallback) {
      this.setStatus({
        mode, upstream: false, healthy: true, secure: true, foreign: false, fallback: true,
        provider: def.id, label: def.label,
        message: `境外 DoH 不可达，已回退至 ${def.label}（境内解析，区域防泄漏降级）`
      });
      return;
    }
    if (def.foreign) {
      this.setStatus({
        mode, upstream: false, healthy: true, secure: true, foreign: true, fallback: false,
        provider: def.id, label: def.label,
        message: `DNS 经由 ${def.label} 的 DoH 加密解析，防区域泄漏`
      });
    } else {
      this.setStatus({
        mode, upstream: false, healthy: true, secure: true, foreign: false, fallback: false,
        provider: def.id, label: def.label,
        message: `DNS 经由 ${def.label} 加密解析（境内解析器，不防区域泄漏）`
      });
    }
  }

  async connectTarget(host, port) {
    const up = this.currentUpstream();
    if (up) {
      this.setStatus(this.upstreamStatus(up));
      if (up.type === 'socks5') return socks5Connect(up, host, port);
      return httpProxyConnect(up, host, port);
    }
    const resolved = await this.resolve(host);
    let lastErr = null;
    for (const item of resolved.ips || []) {
      try {
        return await connectSocket(item.address, port, 6500);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('DNS 未返回可用地址');
  }

  pipePair(client, upstream) {
    let closed = false;
    const closeBoth = () => {
      if (closed) return;
      closed = true;
      try { client.destroy(); } catch (_) {}
      try { upstream.destroy(); } catch (_) {}
    };
    client.on('error', closeBoth);
    upstream.on('error', closeBoth);
    client.on('close', () => { if (!closed) { closed = true; try { upstream.destroy(); } catch (_) {} } });
    upstream.on('close', () => { if (!closed) { closed = true; try { client.destroy(); } catch (_) {} } });
    client.on('end', () => { try { upstream.end(); } catch (_) {} });
    upstream.on('end', () => { try { client.end(); } catch (_) {} });
    client.pipe(upstream);
    upstream.pipe(client);
  }

  async handleConnect(req, clientSocket, head) {
    clientSocket.on('error', () => {});
    let host, port;
    try {
      const parsed = parseAuthority(req.url, 443);
      host = parsed.host; port = parsed.port;
    } catch (err) {
      clientSocket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    let upstream;
    try {
      upstream = await this.connectTarget(host, port);
    } catch (err) {
      const body = Buffer.from(`Veil 代理无法连接 ${host}：${err.message}`, 'utf8');
      clientSocket.end(Buffer.concat([
        Buffer.from(`HTTP/1.1 502 Bad Gateway\r\nProxy-Agent: Veil/1.0\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\nContent-Length: ${body.length}\r\n\r\n`),
        body
      ]));
      return;
    }
    if (clientSocket.destroyed) { upstream.destroy(); return; }
    clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: Veil/1.0\r\n\r\n');
    if (head && head.length) upstream.write(head);
    this.pipePair(clientSocket, upstream);
  }

  simpleResponse(res, code, message) {
    if (res.headersSent) { res.destroy(); return; }
    const body = Buffer.from(message, 'utf8');
    res.writeHead(code, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': body.length,
      'Connection': 'close',
      'Proxy-Agent': 'Veil/1.0'
    });
    res.end(body);
  }

  async handleHttpRequest(req, res) {
    let target;
    try {
      target = new URL(req.url);
    } catch (_) {
      return this.simpleResponse(res, 400, '无效的代理请求');
    }
    if (target.protocol !== 'http:') return this.simpleResponse(res, 400, '仅支持 HTTP/HTTPS 代理请求');
    const host = target.hostname.replace(/^\[|\]$/g, '');
    const port = target.port ? Number(target.port) : 80;
    let socket;
    try {
      socket = await this.connectTarget(host, port);
    } catch (err) {
      return this.simpleResponse(res, 502, `Veil 代理无法连接 ${host}：${err.message}`);
    }
    if (res.destroyed || req.destroyed) { socket.destroy(); return; }
    socket.on('error', () => {});
    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    delete headers['proxy-authorization'];
    headers.connection = 'close';
    class OneShotAgent extends http.Agent {
      createConnection() { return socket; }
    }
    const agent = new OneShotAgent();
    const upstreamReq = http.request({
      host, port, method: req.method, path: target.pathname + target.search,
      headers, agent, setHost: false
    });
    upstreamReq.on('response', (upRes) => {
      if (res.destroyed) { upRes.destroy(); return; }
      res.writeHead(upRes.statusCode || 502, upRes.headers);
      upRes.pipe(res);
      upRes.on('error', () => res.destroy());
    });
    upstreamReq.on('error', (err) => {
      if (!res.headersSent) this.simpleResponse(res, 502, `Veil 代理转发失败：${err.message}`);
      else res.destroy();
    });
    req.on('aborted', () => upstreamReq.destroy());
    res.on('close', () => { try { agent.destroy(); } catch (_) {} try { socket.destroy(); } catch (_) {} });
    req.pipe(upstreamReq);
  }

  async handleUpgrade(req, clientSocket, head) {
    clientSocket.on('error', () => {});
    let target;
    try { target = new URL(req.url); } catch (_) { clientSocket.destroy(); return; }
    if (target.protocol !== 'http:' && target.protocol !== 'ws:') { clientSocket.destroy(); return; }
    const host = target.hostname.replace(/^\[|\]$/g, '');
    const port = target.port ? Number(target.port) : 80;
    let upstream;
    try {
      upstream = await this.connectTarget(host, port);
    } catch (_) {
      clientSocket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    if (clientSocket.destroyed) { upstream.destroy(); return; }
    const lines = [`${req.method} ${target.pathname + target.search} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const key = req.rawHeaders[i];
      const lower = String(key).toLowerCase();
      if (lower === 'proxy-connection' || lower === 'proxy-authorization') continue;
      lines.push(`${key}: ${req.rawHeaders[i + 1]}`);
    }
    upstream.write(lines.join('\r\n') + '\r\n\r\n');
    if (head && head.length) upstream.write(head);
    this.pipePair(clientSocket, upstream);
  }

  async start() {
    if (this.server) return this.port;
    this.server = http.createServer();
    this.server.on('request', (req, res) => { this.handleHttpRequest(req, res).catch(() => this.simpleResponse(res, 502, 'Veil 代理内部错误')); });
    this.server.on('connect', (req, clientSocket, head) => { this.handleConnect(req, clientSocket, head).catch(() => { try { clientSocket.destroy(); } catch (_) {} }); });
    this.server.on('upgrade', (req, clientSocket, head) => { this.handleUpgrade(req, clientSocket, head).catch(() => { try { clientSocket.destroy(); } catch (_) {} }); });
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => resolve());
    });
    this.server.on('error', (err) => console.error('[veil] local proxy error:', err.message));
    this.port = this.server.address().port;
    return this.port;
  }

  async stop() {
    if (!this.server) return;
    for (const socket of this.sockets) { try { socket.destroy(); } catch (_) {} }
    this.sockets.clear();
    await new Promise((resolve) => { this.server.close(() => resolve()); setTimeout(resolve, 500); });
    this.server = null;
  }
}

module.exports = { NetworkController, DOH_PROVIDERS, FOREIGN_ORDER, parseAuthority };
