'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const path = require('node:path');
const { app, BrowserWindow, dialog, session, webContents } = require('electron');

// Load the application's regular main process before Electron's ready event.
assert.ok(process.env.VEIL_USER_DATA, 'A temporary browser profile is required');
app.once('before-quit', (event) => {
  event.preventDefault();
  console.error('Veil quit before the smoke test completed');
  app.exit(1);
});
require('../../src/main/main');

async function waitFor(description, check) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

let requestHeaders;
const server = http.createServer((req, res) => {
  if (req.url !== '/smoke') {
    res.writeHead(404).end();
    return;
  }
  requestHeaders = req.headers;
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Set-Cookie': 'backup-partitioned=test; Secure; Partitioned; SameSite=None'
  });
  res.end(`<!doctype html>
    <title>Veil smoke page</title>
    <script>
      window.veilSmoke = {
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        language: navigator.language,
        winterOffset: new Date('2025-01-01T12:00:00Z').getTimezoneOffset(),
        summerOffset: new Date('2025-07-01T12:00:00Z').getTimezoneOffset()
      };
    </script>`);
});

async function cookieBackupTest(shell) {
  const filePath = path.join(process.env.VEIL_USER_DATA, 'test.veilcookies');
  dialog.showSaveDialog = async () => ({ filePath });
  dialog.showOpenDialog = async () => ({ filePaths: [filePath] });
  dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  const store = session.defaultSession.cookies;
  assert.equal((await store.get({ name: 'backup-partitioned' })).length, 1);
  const added = await shell.executeJavaScript(`window.veil.cookies.set({cookie: {
    domain: 'example.test', name: '__Host-backup', value: 'one', path: '/',
    session: true, secure: true, httpOnly: true, sameSite: 'strict'
  }})`);
  assert.equal(added.ok, true, added.error);
  const expires = Math.floor(Date.now() / 1000) + 3600;
  await store.set({
    url: 'https://example.test/', domain: '.example.test', path: '/local',
    name: 'backup-domain', value: 'two', expirationDate: expires, sameSite: 'lax'
  });
  await store.set({ url: 'https://other.test/', name: 'unrelated', value: 'excluded' });
  await shell.executeJavaScript("window.veil.tab('open-panel', { section: 'cookies' })");
  const run = script => shell.executeJavaScript(`(() => {
    const byId = id => document.getElementById(id);
    ${script}
  })()`);
  await waitFor('the Cookie panel', () => run("return !byId('btn-cookie-export').disabled"));
  const canceled = await run(`
    byId('cookie-search').value = 'BACKUP';
    byId('cookie-search').dispatchEvent(new Event('input'));
    byId('btn-cookie-export').click();
    byId('backup-password').value = 'temporary test password';
    byId('backup-repeat').value = 'different password';
    byId('backup-form').requestSubmit();
    const mismatch = !byId('backup-error').hidden;
    byId('backup-cancel').click();
    return {
      mismatch, closed: byId('backup-modal').hidden,
      cleared: !byId('backup-password').value && !byId('backup-repeat').value
    };
  `);
  assert.deepEqual(canceled, { mismatch: true, closed: true, cleared: true });
  async function transfer(action) {
    await run(`
      byId('btn-cookie-${action}').click();
      byId('backup-password').value = byId('backup-repeat').value = 'temporary test password';
      byId('backup-form').requestSubmit();
    `);
    await waitFor('Cookie ' + action, () => run("return !byId('btn-cookie-import').disabled"));
    assert.equal(await run("return byId('backup-password').value"), '');
    return run("return byId('backup-status').textContent");
  }
  assert.match(await transfer('export'), /已导出 2 个 Cookie，跳过 1 个/);
  await shell.executeJavaScript('window.veil.cookies.clear()');
  assert.match(await transfer('import'), /已导入 2 个 Cookie，跳过 0 个/);
  const restored = await store.get({});
  assert.equal(restored.length, 2);
  const host = restored.find(c => c.name === '__Host-backup');
  assert.ok(host.hostOnly && host.secure && host.httpOnly && host.session);
  assert.equal(host.sameSite, 'strict');
  assert.equal(host.value, 'one');
  const domain = restored.find(c => c.name === 'backup-domain');
  assert.equal(domain.domain, '.example.test');
  assert.equal(domain.path, '/local');
  assert.equal(domain.expirationDate, expires);
  assert.deepEqual((await store.get({ url: 'https://sub.example.test/local' })).map(c => c.name), ['backup-domain']);

  await store.set({
    url: 'https://example.test/', name: '__Host-backup', value: 'local',
    path: '/', secure: true, httpOnly: true, sameSite: 'strict'
  });
  assert.match(await transfer('import'), /已导入 0 个 Cookie，跳过 2 个/);
  const hostValue = async () => (await store.get({ name: '__Host-backup' }))[0].value;
  assert.equal(await hostValue(), 'local');
  dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: true });
  assert.match(await transfer('import'), /已导入 2 个 Cookie，跳过 0 个/);
  assert.equal(await hostValue(), 'one');
}

async function smokeTest() {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/smoke`;
  console.log('Smoke fixture listening');

  await waitFor('the initial new tab', () => webContents.getAllWebContents().some(
    (contents) => contents.getURL().endsWith('/src/pages/newtab.html') && !contents.isLoading()
  ));
  const shell = BrowserWindow.getAllWindows()[0].webContents;
  console.log('New tab loaded, checking the preload bridge');
  const bootstrap = await shell.executeJavaScript('window.veil.bootstrap()');
  assert.equal(bootstrap.state.tabs.length, 1);
  assert.equal(bootstrap.state.nav.isNewTab, true);
  console.log('Preload bridge connected, submitting the address');

  await shell.executeJavaScript(`{
    document.getElementById('address-input').value = ${JSON.stringify(url)};
    document.getElementById('omnibox').requestSubmit();
  }`);
  console.log('Address submitted, waiting for the page');

  const tab = await waitFor('the local page to load', () => webContents.getAllWebContents().find(
    (contents) => contents.getURL() === url && !contents.isLoading()
  ));
  console.log('Local page loaded, checking fingerprint and history');
  assert.equal(await tab.executeJavaScript('typeof window.veil'), 'undefined');
  assert.deepEqual(await tab.executeJavaScript('window.veilSmoke'), {
    timezone: 'America/New_York', language: 'en-US', winterOffset: 300, summerOffset: 240
  });
  assert.equal(requestHeaders['sec-gpc'], '1');
  const history = await shell.executeJavaScript('window.veil.history.list()');
  assert.equal(history.ok, true);
  assert.deepEqual(history.entries.map((entry) => entry.url), [url]);
  console.log('Checking encrypted Cookie backup and restore');
  await cookieBackupTest(shell);
}

smokeTest().then(() => {
  console.log('Electron smoke test passed');
  app.exit(0);
}, (error) => {
  console.error(error);
  app.exit(1);
});
