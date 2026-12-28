const { NetworkController } = require('../src/main/network');
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { once } = require('node:events');

test('system DNS and literal address', async () => {
  const n = new NetworkController({ getNetwork: () => ({dnsMode:'system'}) });
  assert.ok((await n.resolve('localhost')).ips.length);
  assert.equal(n.getStatus().provider, 'system');
  assert.ok((await n.resolve('127.0.0.1')).literal);
});

test('strict DNS rejects an unavailable local DoH resolver without fallback', async t => {
  const server = net.createServer(socket => socket.destroy());
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const n = new NetworkController({getNetwork: () => ({
    dnsMode:'secure', dohProvider:'custom', dohCustom:'https://127.0.0.1:'+server.address().port+'/dns-query'
  })});
  await assert.rejects(n.resolve('localhost'));
  assert.equal(n.getStatus().healthy,false);
  assert.equal(n.getStatus().fallback,false);
});

for (const mode of ['http','socks5']) {
  test(mode+' forwards the hostname to the upstream proxy', {timeout:10000}, async t => {
    let host;
    const server = net.createServer(socket => {
      socket.on('error',()=>{});
      socket.once('data', data => {
        if (mode === 'http') {
          host = data.toString().split(' ')[1];
          socket.write('HTTP/1.1 200 OK\r\n\r\n');
        } else {
          socket.write(Buffer.from([5,0]));
          socket.once('data', req => {
            host = req.toString('ascii',5,5+req[4])+':'+req.readUInt16BE(5+req[4]);
            socket.write(Buffer.from([5,0,0,1,127,0,0,1,0,80]));
          });
        }
      });
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>server.close());
    const n = new NetworkController({ getNetwork: () => ({
      proxyMode:mode, proxyHost:'127.0.0.1', proxyPort:server.address().port
    }) });
    const socket = await n.connectTarget('probe.invalid',443);
    socket.destroy();
    assert.equal(host,'probe.invalid:443');
    assert.equal(n.getStatus().provider,'upstream');
  });
}
