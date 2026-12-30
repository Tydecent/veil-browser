'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { cookieToUrl, normalizeCookie, validateCookieInput } = require('../../src/main/cookies');

const input = {
  name: 'theme', value: 'dark', domain: 'example.test', path: '/settings', session: true
};

test('host-only cookies omit the domain and session cookies omit expiry when saved', () => {
  const { cookie } = validateCookieInput({ ...input, domain: ' Example.TEST ', expirationDate: 1 });
  assert.deepEqual(cookie, {
    name: 'theme', value: 'dark', url: 'http://example.test/settings', path: '/settings',
    secure: false, httpOnly: false, sameSite: 'unspecified'
  });
  const listed = normalizeCookie(input);
  assert.equal(listed.hostOnly, true);
  assert.equal(listed.expirationDate, null);
  assert.deepEqual(validateCookieInput(listed).cookie, cookie);
});

test('domain cookies preserve flags, subdomain scope and fractional expiry in seconds', () => {
  const persistent = {
    ...input, domain: '.example.test', session: false, expirationDate: Math.floor(Date.now() / 1000) + 3600.5,
    sameSite: 'no_restriction', secure: true, httpOnly: true
  };
  const listed = normalizeCookie(persistent);
  assert.equal(listed.hostOnly, false);
  const { session, ...expected } = persistent;
  assert.deepEqual(validateCookieInput(listed).cookie, { ...expected, url: 'https://example.test/settings' });
});

test('cookie URLs handle IPv6 brackets, localhost and default paths', () => {
  for (const domain of ['::1', '[::1]']) {
    const { cookie } = validateCookieInput({ ...input, domain, secure: true });
    assert.equal(cookie.url, 'https://[::1]/settings');
    assert.ok(!Object.hasOwn(cookie, 'domain'));
  }
  assert.equal(cookieToUrl({ domain: 'localhost' }), 'http://localhost/');
  assert.equal(cookieToUrl({ domain: '.example.test', path: 'settings' }), 'http://example.test/settings');
  assert.throws(() => cookieToUrl({ domain: 'user@example.test' }), /域名/);
  assert.throws(() => cookieToUrl({}), /域名/);
});

test('invalid cookie names, values and paths are rejected before writing', () => {
  for (const name of ['', 'two words', 'a=b', 'a;b', '名']) {
    assert.match(validateCookieInput({ ...input, name }).error, /名称/);
  }
  for (const value of ['a\r\nb', 'a\0b', 'a'.repeat(4097)]) {
    assert.match(validateCookieInput({ ...input, value }).error, /值/);
  }
  for (const path of ['relative', '/a;b', '/a\nb', '/a\x7fb']) {
    assert.match(validateCookieInput({ ...input, path }).error, /路径/);
  }
  assert.equal(validateCookieInput({ ...input, value: '' }).cookie.value, '');
});

test('host fields reject URLs, ports, credentials and malformed domain labels', () => {
  for (const domain of ['', '.', 'a..test', '..example.test', 'https://example.test', 'example.test:80',
    'example.test/path', 'user@example.test', '[::1]:443', 'example.test?foo']) {
    assert.match(validateCookieInput({ ...input, domain }).error, /域名/, domain);
  }
});

test('SameSite=None needs Secure and persistent cookies need a future expiry', (t) => {
  assert.match(validateCookieInput({ ...input, sameSite: 'no_restriction' }).error, /Secure/);
  const now = 1800000000;
  t.mock.method(Date, 'now', () => now * 1000);
  for (const expirationDate of [undefined, null, NaN, Infinity, now - 1, now, now + 1]) {
    assert.match(validateCookieInput({ ...input, session: false, expirationDate }).error, /过期时间/);
  }
  const { cookie } = validateCookieInput({ ...input, session: false, expirationDate: now + 2 });
  assert.equal(cookie.expirationDate, now + 2);
});
