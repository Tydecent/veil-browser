'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseAuthority } = require('../../src/main/network');

test('CONNECT authorities support hostnames and bracketed IPv6', () => {
  assert.deepEqual(parseAuthority('example.test', 443), { host: 'example.test', port: 443 });
  assert.deepEqual(parseAuthority('[::1]:8443', 443), { host: '::1', port: 8443 });
});

test('CONNECT authorities reject invalid addresses and ports', () => {
  for (const authority of ['', ':443', '::1', '[::1]:abc', 'example.test:0', 'example.test:65536']) {
    assert.throws(() => parseAuthority(authority, 443), Error, authority);
  }
});
