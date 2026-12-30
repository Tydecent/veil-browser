'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  applyPreset, buildPersona, defaultConfig, sanitizeFingerprint, sanitizeNetwork, sanitizePrivacy
} = require('../../src/main/config');

test('fingerprint settings normalize languages, fonts, and invalid values', () => {
  const fingerprint = sanitizeFingerprint({
    timezone: 'Invalid/Zone',
    language: ' JA_jp ',
    languages: 'en, ja-JP, EN, invalid language',
    fonts: [' Arial ', 'arial', '\u0000', 'Menlo'],
    webrtcMode: 'invalid'
  }, defaultConfig().fingerprint);

  assert.equal(fingerprint.timezone, 'America/New_York');
  assert.equal(fingerprint.language, 'ja-JP');
  assert.equal(fingerprint.locale, 'ja-JP');
  assert.deepEqual(fingerprint.languages, ['ja-JP', 'ja', 'en']);
  assert.deepEqual(fingerprint.fonts, ['Arial', 'Menlo']);
  assert.equal(fingerprint.webrtcMode, 'block');
});

test('an identity preset aligns platform, User-Agent metadata, and Accept-Language', () => {
  const defaults = defaultConfig().fingerprint;
  const fingerprint = applyPreset(defaults, 'us-ny-win');
  const persona = buildPersona(fingerprint, 156);

  assert.equal(defaults.platform, 'macos');
  assert.equal(persona.navPlatform, 'Win32');
  assert.equal(persona.userAgentMetadata.platform, 'Windows');
  assert.match(persona.ua, /Windows NT 10\.0.*Chrome\/156\.0\.0\.0/);
  assert.equal(persona.acceptLanguage, 'en-US,en;q=0.9');
});

test('network settings validate proxy ports and clear credentials in direct mode', () => {
  const network = sanitizeNetwork({
    dnsMode: 'secure',
    dohProvider: 'custom',
    dohCustom: 'http://resolver.test/dns-query',
    proxyMode: 'socks5',
    proxyHost: ' 127.0.0.1 ',
    proxyPort: ' 1080 ',
    proxyUser: 'test-user',
    proxyPass: 'test-password'
  });

  assert.equal(network.dnsMode, 'secure');
  assert.equal(network.dohCustom, '');
  assert.equal(network.proxyHost, '127.0.0.1');
  assert.equal(network.proxyPort, 1080);
  assert.equal(sanitizeNetwork({ proxyPort: '65536' }, network).proxyPort, '');
  assert.deepEqual(sanitizeNetwork({ proxyMode: 'direct' }, network), {
    ...network, proxyMode: 'direct', proxyHost: '', proxyPort: '', proxyUser: '', proxyPass: ''
  });
});

test('privacy updates accept only known boolean switches and retain existing preferences', () => {
  const previous = { ...defaultConfig().privacy, recordHistory: false, clearCookiesOnExit: true };
  const updated = sanitizePrivacy({
    blockThirdPartyCookies: false, clearCookiesOnExit: 'false', sendGpc: 0, extra: true
  }, previous);
  assert.deepEqual(updated, { ...previous, blockThirdPartyCookies: false });
  assert.equal(previous.blockThirdPartyCookies, true);
});
