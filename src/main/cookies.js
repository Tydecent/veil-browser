'use strict';

const net = require('net');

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
  const domain = String(c.domain || '').trim().toLowerCase();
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
  const host = domain.replace(/^\[([^\]]+)\]$/, '$1');
  if (!/^\.?[a-z0-9](?:[a-z0-9\-._]*[a-z0-9])?$/.test(domain) && !net.isIPv6(host)) {
    return { error: 'Cookie 域名格式无效（不要包含协议、路径或端口）' };
  }
  if (domain.startsWith('.') && domain.length < 3) return { error: 'Cookie 域名格式无效' };
  if (domain.replace(/^\./, '').includes('..')) return { error: 'Cookie 域名格式无效' };
  if (/[\x00-\x1f\x7f;]/.test(cookiePath)) return { error: 'Cookie 路径包含无效字符' };
  if (!cookiePath.startsWith('/')) return { error: 'Cookie 路径必须以 / 开头' };
  if (sameSite === 'no_restriction' && !secure) return { error: 'SameSite=None 必须同时启用 Secure' };
  let expirationDate;
  if (!session) {
    const exp = Number(c.expirationDate);
    if (!Number.isFinite(exp) || exp <= Date.now() / 1000 + 1) return { error: '过期时间必须晚于当前时间' };
    expirationDate = exp;
  }
  const details = { url: cookieToUrl({ domain, path: cookiePath, secure }), name, value, path: cookiePath, secure, httpOnly, sameSite };
  // Electron expands an explicit domain to subdomains, even without a leading dot.
  if (domain.startsWith('.')) details.domain = domain;
  if (!session) details.expirationDate = expirationDate;
  return { cookie: details };
}

module.exports = { cookieToUrl, normalizeCookie, validateCookieInput };
