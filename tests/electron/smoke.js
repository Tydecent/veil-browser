'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow, webContents } = require('electron');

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
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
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
  assert.deepEqual(await tab.executeJavaScript('window.veilSmoke'), {
    timezone: 'America/New_York', language: 'en-US', winterOffset: 300, summerOffset: 240
  });
  assert.equal(requestHeaders['sec-gpc'], '1');
  const history = await shell.executeJavaScript('window.veil.history.list()');
  assert.equal(history.ok, true);
  assert.deepEqual(history.entries.map((entry) => entry.url), [url]);
}

smokeTest().then(() => {
  console.log('Electron smoke test passed');
  app.exit(0);
}, (error) => {
  console.error(error);
  app.exit(1);
});
