'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { transferCookies } = require('../../src/main/cookie-backup');

const password = '备份测试 password 123';
const cookie = {
  domain: 'example.test', name: 'theme', value: 'private test value', path: '/',
  session: true, secure: true, httpOnly: true, sameSite: 'None'
};

function fixture(t, cookies = [cookie]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veil-backup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'test.veilcookies');
  const win = { webContents: { debugger: {
    isAttached: () => true,
    sendCommand: async () => ({ cookies })
  } } };
  const dialog = {
    showOpenDialog: async () => ({ filePaths: [filePath] }),
    showSaveDialog: async () => ({ filePath }),
    showMessageBox: async () => ({ response: 1, checkboxChecked: false })
  };
  const writes = [];
  const store = {
    get: async () => [],
    set: async (details) => writes.push(details),
    flushStore: async () => {}
  };
  const run = (action, options) => transferCookies(win, dialog, store, { action, password, ...options });
  return { filePath, run, writes, dialog, store };
}

test('filtered backups exclude partitioned and invalid records and preserve scope', async t => {
  const { filePath, run, writes } = fixture(t, [
    cookie, { ...cookie, domain: '.example.test', session: false, expires: Date.now() / 1000 + 1000 },
    { ...cookie, domain: 'other.test' }, { ...cookie, partitionKey: { topLevelSite: 'https://a.test' } },
    { ...cookie, partitionKeyOpaque: true }, { ...cookie, session: false, expires: 1 },
    { ...cookie, domain: 'example.test:443' }, { ...cookie, secure: false }
  ]);
  assert.deepEqual(await run('export', { query: ' EXAMPLE ' }), { ok: true, count: 2, skipped: 5 });
  const data = fs.readFileSync(filePath);
  for (const value of [cookie.domain, cookie.value, password]) assert.equal(data.includes(value), false);
  if (process.platform !== 'win32') assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
  assert.deepEqual(await run('import'), { ok: true, count: 2, skipped: 0, failed: 0 });
  assert.deepEqual(writes[0], {
    url: 'https://example.test/', name: 'theme', value: cookie.value, path: '/',
    secure: true, httpOnly: true, sameSite: 'no_restriction'
  });
  assert.equal(writes[1].domain, '.example.test');
  assert.ok(writes[1].expirationDate > Date.now() / 1000);
});

test('wrong passwords, corruption and invalid files never reach confirmation or writes', async t => {
  const { filePath, run, writes, dialog } = fixture(t);
  let confirmations = 0;
  dialog.showMessageBox = async () => { confirmations++; return { response: 1 }; };
  assert.equal((await run('export', { password: 'short' })).ok, false);
  assert.equal(fs.existsSync(filePath), false);
  assert.equal((await run('export')).ok, true);
  const original = fs.readFileSync(filePath);
  assert.match((await run('import', { password: password + '!' })).error, /密码/);
  original[original.length - 1] ^= 1;
  fs.writeFileSync(filePath, original);
  assert.match((await run('import')).error, /损坏/);
  fs.writeFileSync(filePath, JSON.stringify([cookie]));
  assert.equal((await run('import')).ok, false);
  fs.truncateSync(filePath, 32 * 1024 * 1024 + 1);
  assert.match((await run('import')).error, /32 MiB/);
  assert.equal(confirmations, 0);
  assert.deepEqual(writes, []);
});

test('cancel, merge, explicit overwrite and partial rejection are reported separately', async t => {
  const { run, writes, dialog, store } = fixture(t, [cookie, { ...cookie, path: '/other' }]);
  assert.equal((await run('export')).ok, true);
  dialog.showMessageBox = async () => ({ response: 0 });
  assert.deepEqual(await run('import'), { ok: true, canceled: true });
  assert.equal(writes.length, 0);
  store.get = async () => [{ ...cookie, value: 'current' }];
  dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  assert.deepEqual(await run('import'), { ok: true, count: 1, skipped: 1, failed: 0 });
  assert.equal(writes[0].path, '/other');
  dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: true });
  store.set = async details => {
    if (details.path === '/other') throw new Error('rejected');
    writes.push(details);
  };
  assert.deepEqual(await run('import'), { ok: true, count: 1, skipped: 0, failed: 1 });
  assert.equal(writes[1].path, '/');
});

test('canceling file selection preserves the destination and skips confirmation', async t => {
  const { filePath, run, dialog, writes } = fixture(t);
  fs.writeFileSync(filePath, 'previous backup');
  dialog.showSaveDialog = async () => ({ canceled: true });
  dialog.showOpenDialog = async () => ({ canceled: true });
  const confirm = t.mock.method(dialog, 'showMessageBox');
  for (const action of ['export', 'import']) {
    assert.deepEqual(await run(action), { ok: true, canceled: true });
  }
  assert.equal(confirm.mock.callCount(), 0);
  assert.equal(fs.readFileSync(filePath, 'utf8'), 'previous backup');
  assert.deepEqual(writes, []);
});

test('export refuses empty selections and oversized batches before prompting for a path', async t => {
  const batch = Array.from({ length: 10001 }, (_, index) => ({ ...cookie, name: 'theme' + index }));
  const { run, dialog, filePath } = fixture(t, batch);
  const save = t.mock.method(dialog, 'showSaveDialog');
  assert.match((await run('export', { query: 'missing' })).error, /没有可导出/);
  assert.match((await run('export')).error, /10000/);
  assert.equal(save.mock.callCount(), 0);
  assert.equal(fs.existsSync(filePath), false);
});

test('failed final rename cleans up the temporary backup and preserves existing files', async t => {
  const { run, filePath } = fixture(t);
  fs.mkdirSync(filePath);
  const existing = path.join(filePath, 'keep.txt');
  fs.writeFileSync(existing, 'keep');
  const result = await run('export');
  assert.equal(result.ok, false);
  assert.deepEqual(fs.readdirSync(path.dirname(filePath)), [path.basename(filePath)]);
  assert.equal(fs.readFileSync(existing, 'utf8'), 'keep');
});

test('a copied backup restores into another profile and skips records expired since export', async t => {
  const now = 1800000000;
  let seconds = now;
  t.mock.method(Date, 'now', () => seconds * 1000);
  const source = fixture(t, [
    { ...cookie, name: 'pref-1', session: false, expires: now + 60 },
    { ...cookie, name: 'pref-2', session: false, expires: now + 3600 },
    { ...cookie, name: 'unselected' }
  ]);
  const target = fixture(t, []);
  const flush = t.mock.method(target.store, 'flushStore');
  const confirm = t.mock.method(target.dialog, 'showMessageBox');
  assert.deepEqual(await source.run('export', { query: 'PREF-' }), { ok: true, count: 2, skipped: 0 });
  fs.copyFileSync(source.filePath, target.filePath);
  seconds += 120;
  assert.deepEqual(await target.run('import'), { ok: true, count: 1, skipped: 1, failed: 0 });
  assert.deepEqual(target.writes.map(c => c.name), ['pref-2']);
  assert.equal(target.writes[0].expirationDate, now + 3600);
  assert.equal(flush.mock.callCount(), 1);
  const preview = confirm.mock.calls[0].arguments[1];
  assert.match(preview.detail, /example\.test/);
  assert.ok(!preview.detail.includes(cookie.value));
  assert.equal(preview.checkboxChecked, false);
  assert.equal(preview.defaultId, preview.cancelId);
});

test('expiry is checked again after the user confirms an import', async t => {
  const now = 1800000000;
  let seconds = now;
  t.mock.method(Date, 'now', () => seconds * 1000);
  const { run, writes, dialog, store } = fixture(t, [{ ...cookie, session: false, expires: now + 10 }]);
  const flush = t.mock.method(store, 'flushStore');
  assert.equal((await run('export')).ok, true);
  dialog.showMessageBox = async () => {
    seconds += 20;
    return { response: 1, checkboxChecked: true };
  };
  assert.deepEqual(await run('import'), { ok: true, count: 0, skipped: 1, failed: 0 });
  assert.deepEqual(writes, []);
  assert.equal(flush.mock.callCount(), 0);
});

test('a flush failure reports that writes occurred without exposing internal errors', async t => {
  const { run, writes, store } = fixture(t);
  assert.equal((await run('export')).ok, true);
  store.flushStore = async () => { throw new Error('sensitive file path'); };
  const result = await run('import');
  assert.equal(writes.length, 1);
  assert.equal(result.ok, false);
  assert.match(result.error, /已写入 1 个 Cookie/);
  assert.doesNotMatch(result.error, /sensitive file path/);
});
