'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { ConfigStore, defaultConfig } = require('../../src/main/config');
const { HistoryVault } = require('../../src/main/vault');

function temporaryProfile(t) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'veil-profile-test-'));
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
  return profile;
}

test('configuration survives reopening and falls back to defaults for an unreadable config', (t) => {
  const profile = temporaryProfile(t);
  const initial = new ConfigStore(profile);
  initial.updateNetwork({ dnsMode: 'system' });
  initial.updatePrivacy({ recordHistory: false });
  initial.updateUi({ panelOpen: true, lastPanel: 'network' });

  const reopened = new ConfigStore(profile);
  assert.deepEqual(reopened.config, initial.config);
  assert.equal(reopened.config.network.dnsMode, 'system');
  assert.equal(reopened.config.privacy.recordHistory, false);
  assert.deepEqual(reopened.config.ui, { panelOpen: true, lastPanel: 'network' });

  fs.writeFileSync(reopened.file, '{');
  assert.deepEqual(new ConfigStore(profile).config, defaultConfig());
});

test('history survives reopening and deletions are persisted', (t) => {
  const profile = temporaryProfile(t);
  const first = new HistoryVault(profile);
  const url = 'https://example.test/veil-history';
  const title = 'Veil integration history';
  const id = first.addVisit(url, title);
  const stored = fs.readFileSync(path.join(profile, 'history.enc'), 'utf8');

  assert.ok(id);
  assert.ok(!stored.includes(url) && !stored.includes(title));

  const reopened = new HistoryVault(profile);
  const visits = reopened.list();
  assert.equal(visits.length, 1);
  assert.deepEqual({ id: visits[0].id, url: visits[0].url, title: visits[0].title }, { id, url, title });
  assert.equal(reopened.remove(id), true);
  assert.deepEqual(new HistoryVault(profile).list(), []);
});

test('cookie privacy switches persist across restarts and reset keeps the selected panel', t => {
  const profile = temporaryProfile(t);
  const first = new ConfigStore(profile);
  first.updateUi({ panelOpen: true, lastPanel: 'cookies' });
  first.updatePrivacy({ clearCookiesOnExit: true, blockThirdPartyCookies: false });
  first.updatePrivacy({ sendGpc: false });

  const reopened = new ConfigStore(profile);
  assert.deepEqual(reopened.config.privacy, {
    ...defaultConfig().privacy, clearCookiesOnExit: true, blockThirdPartyCookies: false, sendGpc: false
  });
  reopened.reset();
  const reset = new ConfigStore(profile);
  assert.deepEqual(reset.config.privacy, defaultConfig().privacy);
  assert.deepEqual(reset.config.ui, { panelOpen: true, lastPanel: 'cookies' });
});
