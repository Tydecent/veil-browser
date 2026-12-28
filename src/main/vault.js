'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_ENTRIES = 5000;

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return url; }
}

class HistoryVault {
  constructor(dir, options = {}) {
    this.dir = dir;
    this.file = path.join(dir, 'history.enc');
    this.keyFile = path.join(dir, '.vault-key');
    this.onChange = options.onChange || (() => {});
    this.entries = [];
    this.key = this.loadKey();
    this.load();
  }

  loadKey() {
    try {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const raw = fs.readFileSync(this.keyFile);
      if (raw.length === 32) return raw;
    } catch (_) {}
    const key = crypto.randomBytes(32);
    try {
      fs.writeFileSync(this.keyFile, key, { mode: 0o600 });
      fs.chmodSync(this.keyFile, 0o600);
    } catch (err) {
      console.error('[veil] cannot persist vault key:', err.message);
    }
    return key;
  }

  load() {
    try {
      const payload = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const iv = Buffer.from(payload.iv, 'base64');
      const tag = Buffer.from(payload.tag, 'base64');
      const data = Buffer.from(payload.data, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
      const decoded = JSON.parse(plain);
      if (decoded && Array.isArray(decoded.entries)) {
        this.entries = decoded.entries.filter((e) => e && typeof e.url === 'string' && typeof e.id === 'string').slice(0, MAX_ENTRIES);
      }
    } catch (_) {
      this.entries = [];
    }
  }

  save() {
    try {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const plain = JSON.stringify({ version: 1, entries: this.entries });
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
      const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      const payload = JSON.stringify({
        v: 1, alg: 'aes-256-gcm', iv: iv.toString('base64'), tag: tag.toString('base64'), data: encrypted.toString('base64')
      });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, payload, { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[veil] failed to save history vault:', err.message);
    }
  }

  notify() {
    try { this.onChange(); } catch (_) {}
  }

  addVisit(url, title) {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
    const now = Date.now();
    const cleanTitle = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const recentIndex = this.entries.findIndex((e) => e.url === url && now - e.visitedAt < 45000);
    if (recentIndex !== -1) {
      const entry = this.entries[recentIndex];
      entry.visitedAt = now;
      entry.visitCount = (entry.visitCount || 1) + 1;
      if (cleanTitle) entry.title = cleanTitle;
      if (recentIndex > 0) {
        this.entries.splice(recentIndex, 1);
        this.entries.unshift(entry);
      }
      this.save();
      this.notify();
      return entry.id;
    }
    const entry = {
      id: crypto.randomUUID(), url, title: cleanTitle || hostOf(url) || url, visitedAt: now, visitCount: 1
    };
    this.entries.unshift(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries.length = MAX_ENTRIES;
    this.save();
    this.notify();
    return entry.id;
  }

  updateTitle(id, title) {
    if (!id) return;
    const clean = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!clean) return;
    const entry = this.entries.find((e) => e.id === id);
    if (!entry || entry.title === clean) return;
    entry.title = clean;
    this.save();
    this.notify();
  }

  list() {
    return this.entries.map((e) => ({ ...e }));
  }

  remove(id) {
    const index = this.entries.findIndex((e) => e.id === id);
    if (index === -1) return false;
    this.entries.splice(index, 1);
    this.save();
    this.notify();
    return true;
  }

  clear() {
    if (!this.entries.length) return 0;
    const count = this.entries.length;
    this.entries = [];
    this.save();
    this.notify();
    return count;
  }
}

module.exports = { HistoryVault, hostOf };
