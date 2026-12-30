'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('veil', {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  tab: (action, payload) => ipcRenderer.invoke('tabs:action', action, payload || {}),
  saveFingerprint: (fingerprint) => ipcRenderer.invoke('config:saveFingerprint', fingerprint),
  saveNetwork: (network) => ipcRenderer.invoke('config:saveNetwork', network),
  savePrivacy: (privacy) => ipcRenderer.invoke('config:savePrivacy', privacy),
  resetConfig: () => ipcRenderer.invoke('config:reset'),
  history: {
    list: () => ipcRenderer.invoke('history:list'),
    remove: (id) => ipcRenderer.invoke('history:delete', id),
    clear: () => ipcRenderer.invoke('history:clear')
  },
  cookies: {
    list: () => ipcRenderer.invoke('cookies:list'),
    transfer: (options) => ipcRenderer.invoke('cookies:transfer', options),
    set: (payload) => ipcRenderer.invoke('cookies:set', payload),
    remove: (cookie) => ipcRenderer.invoke('cookies:remove', cookie),
    clear: () => ipcRenderer.invoke('cookies:clear'),
    clearSite: (site) => ipcRenderer.invoke('cookies:clearSite', site)
  },
  clearData: (what) => ipcRenderer.invoke('privacy:clear', what),
  windowAction: (action) => ipcRenderer.invoke('window:action', action),
  onState: (cb) => subscribe('state:update', cb),
  onConfig: (cb) => subscribe('config:changed', cb),
  onToast: (cb) => subscribe('ui:toast', cb),
  onNetworkStatus: (cb) => subscribe('net:status', cb),
  onHistoryChanged: (cb) => subscribe('history:changed', cb),
  onCookiesChanged: (cb) => subscribe('cookies:changed', cb),
  onFocusAddress: (cb) => subscribe('ui:focus-address', cb)
});
