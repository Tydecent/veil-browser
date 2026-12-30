'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { promisify } = require('node:util');
const { normalizeCookie, validateCookieInput } = require('./cookies');

const scrypt = promisify(crypto.scrypt);
const filters = [{ name: 'Veil 加密 Cookie 备份', extensions: ['veilcookies'] }];
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_COOKIES = 10000;
// Version 1: magic | salt (16) | IV (12) | ciphertext | GCM tag (16).
const MAGIC = Buffer.from('VEIL-COOKIES\x01');
const HEADER_SIZE = MAGIC.length + 16 + 12;
const TAG_SIZE = 16;

class BackupError extends Error {}

async function deriveKey(password, header) {
  const salt = header.subarray(MAGIC.length, MAGIC.length + 16);
  return scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
}

async function encryptBackup(records, password) {
  const header = Buffer.concat([MAGIC, crypto.randomBytes(28)]);
  const key = await deriveKey(password, header);
  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', key, header.subarray(-12));
    cipher.setAAD(header);
    const body = cipher.update(JSON.stringify(records), 'utf8');
    return Buffer.concat([header, body, cipher.final(), cipher.getAuthTag()]);
  } finally {
    key.fill(0);
  }
}

async function decryptBackup(data, password) {
  if (data.length <= HEADER_SIZE + TAG_SIZE || !data.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new BackupError('请选择受支持的 Veil 加密 Cookie 备份');
  }
  const header = data.subarray(0, HEADER_SIZE);
  const key = await deriveKey(password, header);
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, header.subarray(-12));
    decipher.setAAD(header);
    decipher.setAuthTag(data.subarray(-TAG_SIZE));
    const body = decipher.update(data.subarray(HEADER_SIZE, -TAG_SIZE));
    const plain = Buffer.concat([body, decipher.final()]);
    return JSON.parse(plain.toString('utf8'));
  } catch {
    throw new BackupError('密码错误或备份文件已损坏');
  } finally {
    key.fill(0);
  }
}

async function readBackup(filePath) {
  const file = await fs.open(filePath, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new BackupError('请选择不超过 32 MiB 的备份文件');
    const data = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset);
      if (!bytesRead) throw new BackupError('备份文件不完整');
      offset += bytesRead;
    }
    return data;
  } finally {
    await file.close();
  }
}

async function saveBackup(filePath, data) {
  if (data.length > MAX_BYTES) throw new BackupError('备份超过 32 MiB，请先筛选 Cookie');
  const tmp = filePath + '.' + crypto.randomUUID() + '.tmp';
  try {
    await fs.writeFile(tmp, data, { flag: 'wx', mode: 0o600 });
    await fs.rename(tmp, filePath);
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}

// Electron's cookies.get({}) omits partition keys. Never restore a partitioned
// cookie as an ordinary cookie. Use the shell's own session, independent of tabs.
async function snapshot(win) {
  const debug = win.webContents.debugger;
  const attached = debug.isAttached();
  if (!attached) debug.attach('1.3');
  try {
    const { cookies } = await debug.sendCommand('Storage.getCookies');
    return cookies;
  } finally {
    if (!attached && debug.isAttached()) debug.detach();
  }
}

function cookieKey(c) {
  return JSON.stringify([c.domain, c.path, c.name]);
}

function toRecord(c) {
  if (c.partitionKey != null || c.partitionKeyOpaque) return null;
  const sameSite = { Strict: 'strict', Lax: 'lax', None: 'no_restriction' }[c.sameSite];
  return normalizeCookie({ ...c, sameSite, expirationDate: c.session ? null : c.expires });
}

function restoreDetails(c) {
  if (!c || typeof c.name !== 'string' || typeof c.value !== 'string' ||
      typeof c.domain !== 'string' || typeof c.path !== 'string' ||
      typeof c.session !== 'boolean' || typeof c.secure !== 'boolean' || typeof c.httpOnly !== 'boolean' ||
      c.hostOnly !== !c.domain.startsWith('.') || c.partitionKey != null || c.partitionKeyOpaque ||
      (c.session ? c.expirationDate !== null : !Number.isFinite(c.expirationDate))) return null;
  const { cookie } = validateCookieInput(c);
  if (!cookie || cookie.sameSite !== c.sameSite || cookie.path !== c.path) return null;
  // Reject non-canonical hosts (including URL aliases for IPv4 addresses).
  if (URL.parse(cookie.url)?.hostname !== c.domain.replace(/^\./, '')) return null;
  return cookie;
}

async function exportCookies(win, dialog, password, query) {
  const q = query.trim().toLowerCase();
  const matched = (await snapshot(win)).filter(c =>
    c.domain.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
  const records = matched.map(toRecord).filter(restoreDetails);
  if (!records.length) throw new BackupError('没有可导出的 Cookie，分区或不支持的条目会跳过');
  if (records.length > MAX_COOKIES) throw new BackupError('单次最多导出 10000 个 Cookie，请先筛选');
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: '导出 ' + records.length + ' 个 Cookie', filters, properties: ['showOverwriteConfirmation'],
    defaultPath: 'Veil-' + new Date().toISOString().slice(0, 10) + '.veilcookies'
  });
  if (canceled || !filePath) return { canceled: true };
  await saveBackup(filePath, await encryptBackup(records, password));
  return { count: records.length, skipped: matched.length - records.length };
}

async function importCookies(win, dialog, store, password) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: '选择 Veil 加密 Cookie 备份', filters, properties: ['openFile']
  });
  if (canceled || !filePaths.length) return { canceled: true };
  const records = await decryptBackup(await readBackup(filePaths[0]), password);
  if (!Array.isArray(records) || records.length > MAX_COOKIES) throw new BackupError('备份内容无效或条目过多');
  const valid = new Map();
  for (const record of records) {
    const details = restoreDetails(record);
    if (details) valid.set(cookieKey(record), details);
  }
  if (!valid.size) throw new BackupError('备份中没有有效且未过期的 Cookie');
  const domains = [...new Set([...valid.values()].map(c => new URL(c.url).hostname))];
  const preview = domains.slice(0, 4).join('、') + (domains.length > 4 ? ' 等' : '');
  const { response, checkboxChecked } = await dialog.showMessageBox(win, {
    type: 'warning', title: '导入 Cookie', message: '从可信备份恢复 Cookie？',
    detail: `${preview}（${domains.length} 个主机），共 ${valid.size} 个有效 Cookie。\n` +
      '导入可能改变网站登录状态。默认保留本机已有的同域名、同路径、同名 Cookie。',
    buttons: ['取消', '导入'], cancelId: 0, defaultId: 0,
    checkboxLabel: '覆盖本机已有的同项 Cookie', checkboxChecked: false
  });
  if (response !== 1) return { canceled: true };

  const existing = new Set((await store.get({})).map(cookieKey));
  let count = 0;
  let failed = 0;
  for (const [key, details] of valid) {
    if (!checkboxChecked && existing.has(key)) continue;
    if (details.expirationDate !== undefined && details.expirationDate <= Date.now() / 1000 + 1) continue;
    try {
      await store.set(details);
      count++;
    } catch {
      failed++;
    }
  }
  if (count) {
    try { await store.flushStore(); }
    catch { throw new BackupError(`已写入 ${count} 个 Cookie，但保存到磁盘失败`); }
  }
  return { count, skipped: records.length - count - failed, failed };
}

async function transferCookies(win, dialog, store, { action, password, query = '' } = {}) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    return { ok: false, error: '备份密码需要 12 至 256 个字符' };
  }
  try {
    if (action === 'export') return { ok: true, ...await exportCookies(win, dialog, password, query) };
    if (action === 'import') return { ok: true, ...await importCookies(win, dialog, store, password) };
    return { ok: false, error: '无效的备份操作' };
  } catch (err) {
    return { ok: false, error: err instanceof BackupError ? err.message : '备份操作失败，请检查文件和读写权限' };
  }
}

module.exports = { transferCookies };
