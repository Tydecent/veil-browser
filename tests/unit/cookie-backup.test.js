'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { transferCookies } = require('../../src/main/cookie-backup');

test('invalid backup requests stop before accessing a session or opening a file dialog', async () => {
  for (const password of [null, 123, '', 'x'.repeat(11), 'x'.repeat(257)]) {
    const result = await transferCookies(null, null, null, { action: 'export', password });
    assert.equal(result.ok, false);
    assert.match(result.error, /密码/);
  }
  for (const length of [12, 256]) {
    const result = await transferCookies(null, null, null, { action: 'other', password: 'x'.repeat(length) });
    assert.equal(result.ok, false);
    assert.match(result.error, /无效的备份操作/);
  }
});

test('a failed export releases only the debugger attachment it created', async () => {
  for (const alreadyAttached of [true, false]) {
    let attached = alreadyAttached;
    const calls = [];
    const debug = {
      isAttached: () => attached,
      attach() { calls.push('attach'); attached = true; },
      detach() { calls.push('detach'); attached = false; },
      async sendCommand(command) {
        calls.push(command);
        throw new Error('private debugger details');
      }
    };
    const result = await transferCookies({ webContents: { debugger: debug } }, null, null, {
      action: 'export', password: 'test-only password'
    });
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.error, /private debugger details/);
    assert.deepEqual(calls, alreadyAttached ? ['Storage.getCookies'] : ['attach', 'Storage.getCookies', 'detach']);
    assert.equal(attached, alreadyAttached);
  }
});
