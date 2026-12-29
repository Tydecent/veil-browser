'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const net = require('node:net');
const { test } = require('node:test');
const { NetworkController } = require('../../src/main/network');

const loopback = '127.0.0.1';

async function listen(t, server) {
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  server.listen(0, loopback);
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    for (const socket of sockets) socket.destroy();
  }));
  return server.address().port;
}

async function startProxy(t) {
  const proxy = new NetworkController({ getNetwork: () => ({ dnsMode: 'system' }) });
  await proxy.start();
  t.after(() => proxy.stop());
  return proxy.port;
}

test('the outbound HTTP proxy forwards the request and response', async (t) => {
  const originPort = await listen(t, http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      path: req.url, method: req.method, host: req.headers.host, body: Buffer.concat(chunks).toString()
    }));
  }));
  const proxyPort = await startProxy(t);
  const originHost = `${loopback}:${originPort}`;
  const request = http.request({
    hostname: loopback,
    port: proxyPort,
    method: 'POST',
    path: `http://${originHost}/submit?source=test`,
    headers: { Host: originHost },
    signal: t.signal
  });
  const response = once(request, 'response');
  request.end('veil payload');

  const [res] = await response;
  const chunks = [];
  for await (const chunk of res) chunks.push(chunk);
  assert.equal(res.statusCode, 201);
  assert.deepEqual(JSON.parse(Buffer.concat(chunks)), {
    path: '/submit?source=test', method: 'POST', host: originHost, body: 'veil payload'
  });
});

test('CONNECT tunnels bytes between the client and the destination', async (t) => {
  const server = net.createServer((socket) => {
    socket.on('error', () => socket.destroy());
    socket.once('data', (data) => socket.end(data));
  });
  const originPort = await listen(t, server);
  const proxyPort = await startProxy(t);
  const request = http.request({
    hostname: loopback,
    port: proxyPort,
    method: 'CONNECT',
    path: `${loopback}:${originPort}`,
    signal: t.signal
  });
  const connected = once(request, 'connect');
  request.end();

  const [res, socket, head] = await connected;
  t.after(() => socket.destroy());
  assert.equal(res.statusCode, 200);
  socket.write('v');

  const chunks = [head];
  for await (const chunk of socket) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), 'v');
});
