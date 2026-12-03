// Bridge test: TikTok events (current v3 field names) must reach the game as the right
// comment / gift / like messages. Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const net = require('net');
const { createBridge } = require('../bridge/bridge');

test('TikTok events reach the game page', { timeout: 15000 }, async () => {
  const port = 8190 + Math.floor(Math.random() * 50);
  const b = createBridge({ port, log: () => {}, search: async q => [{ id: 'x', title: q, seconds: 100 }] });
  let ws;
  try {
  b.connect('someone');
  for (let i = 0; i < 100 && !b._conn(); i++) await new Promise(r => setTimeout(r, 50));
  const conn = b._conn();
  assert.ok(conn, 'connection object created');

  ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const got = [];
  ws.on('message', m => { const e = JSON.parse(m); if (e.type !== 'status') got.push(e); });
  await new Promise(r => ws.on('open', r));

  const ana = { id: '11', displayId: 'ana_h', nickname: 'Ana' };
  const budi = { id: '22', displayId: 'budi_h', nickname: 'Budi' };
  conn.emit('chat', { user: ana, content: '1' });
  conn.emit('chat', { user: budi, content: 'A' });
  conn.emit('gift', { user: ana, gift: { name: 'Rose', diamondCount: 1, type: 1, image: { urlList: ['https://x/rose.png'] } }, repeatCount: 3, repeatEnd: 0 });
  conn.emit('gift', { user: ana, gift: { name: 'Rose', diamondCount: 1, type: 1, image: { urlList: ['https://x/rose.png'] } }, repeatCount: 5, repeatEnd: 1 });
  conn.emit('like', { user: budi, count: 15, total: '500' });
  ws.send(JSON.stringify({ type: 'ytsearch', id: 7, q: 'some song' }));
  await new Promise(r => setTimeout(r, 400));

  const comments = got.filter(e => e.type === 'comment');
  assert.deepStrictEqual(comments.map(c => [c.user, c.nickname, c.text]), [['ana_h', 'Ana', '1'], ['budi_h', 'Budi', 'A']]);
  const gifts = got.filter(e => e.type === 'gift');
  assert.strictEqual(gifts.length, 1, 'a gift combo is sent once, when it ends');
  assert.deepStrictEqual([gifts[0].user, gifts[0].giftName, gifts[0].coins, gifts[0].repeat, gifts[0].image], ['ana_h', 'Rose', 1, 5, 'https://x/rose.png']);
  const like = got.find(e => e.type === 'like');
  assert.deepStrictEqual([like.user, like.count], ['budi_h', 15]);
  const yt = got.find(e => e.type === 'ytresult');
  assert.strictEqual(yt.id, 7); assert.strictEqual(yt.results[0].title, 'some song');

  } finally {
    if (ws) ws.close();
    b.close();
  }
});

const tick = ms => new Promise(r => setTimeout(r, ms));
const openWs = (port, opts) => new Promise(resolve => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, opts);
  ws.once('open', () => resolve({ ws, ok: true }));
  ws.once('unexpected-response', (_req, res) => resolve({ ws, ok: false, code: res.statusCode }));
  ws.once('error', e => resolve({ ws, ok: false, error: e.message }));
});

test('events from an abandoned TikTok connection are ignored', { timeout: 15000 }, async () => {
  const port = 8250 + Math.floor(Math.random() * 50);
  const b = createBridge({ port, log: () => {}, search: async () => [] });
  let ws;
  try {
    b.connect('someone');
    for (let i = 0; i < 100 && !b._conn(); i++) await tick(50);
    const old = b._conn();
    assert.ok(old);
    b.connect('someone');                   // "Go live" pressed again: a new connection replaces the old one
    for (let i = 0; i < 100 && (!b._conn() || b._conn() === old); i++) await tick(50);
    const cur = b._conn();
    assert.ok(cur && cur !== old, 'a new connection object');
    ({ ws } = await openWs(port));
    const got = [];
    ws.on('message', m => { const e = JSON.parse(m); if (e.type === 'comment') got.push(e.text); });
    const user = { id: '1', displayId: 'ana', nickname: 'Ana' };
    old.emit('chat', { user, content: 'from old' });
    cur.emit('chat', { user, content: 'from new' });
    await tick(200);
    b.disconnect();                          // "Stop": nothing gets through any more
    cur.emit('chat', { user, content: 'after stop' });
    old.emit('chat', { user, content: 'after stop (old)' });
    await tick(200);
    assert.deepStrictEqual(got, ['from new']);
  } finally { if (ws) ws.close(); b.close(); }
});

test('only the game page may connect, and bad frames do not crash the bridge', { timeout: 15000 }, async () => {
  const port = 8300 + Math.floor(Math.random() * 50);
  const b = createBridge({ port, log: () => {}, search: async () => [] });
  const socks = [];
  try {
    await tick(100);
    const evil = await openWs(port, { origin: 'https://evil.example' });
    assert.strictEqual(evil.ok, false, 'other websites are refused');
    for (const origin of [undefined, 'null', 'file://', 'http://localhost:8080', 'http://127.0.0.1:5000']) {
      const r = await openWs(port, origin ? { origin } : {}); socks.push(r.ws);
      assert.ok(r.ok, 'allowed origin ' + origin);
    }
    // a text frame with invalid UTF-8, sent raw
    await new Promise(resolve => {
      const s = net.connect(port, '127.0.0.1', () => s.write('GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n'));
      s.on('error', resolve); s.on('close', resolve);
      s.once('data', () => {
        const payload = Buffer.from([0xff, 0xfe]), mask = Buffer.from([1, 2, 3, 4]);
        s.write(Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, Buffer.from(payload.map((x, i) => x ^ mask[i % 4]))]));
        setTimeout(resolve, 1000);
      });
    });
    // an oversized message closes only that connection
    const big = await openWs(port); socks.push(big.ws);
    big.ws.on('error', () => {});
    const closed = new Promise(r => big.ws.once('close', code => r(code)));
    big.ws.send('x'.repeat(200 * 1024));
    assert.strictEqual(await closed, 1009);
    const after = await openWs(port); socks.push(after.ws);
    assert.ok(after.ok, 'bridge still accepts connections');
  } finally { for (const s of socks) try { s.close(); } catch (e) {} b.close(); }
});

test('the bridge serves the game fonts, and nothing else from disk', { timeout: 15000 }, async () => {
  const http = require('http');
  const port = 8350 + Math.floor(Math.random() * 50);
  const b = createBridge({ port, log: () => {}, search: async () => [] });
  const get = (path, method = 'GET') => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks) }));
    });
    req.on('error', reject); req.end();
  });
  try {
    await tick(100);
    const f = await get('/fonts/nunito-latin-900-normal.woff2');
    assert.strictEqual(f.status, 200);
    assert.strictEqual(f.type, 'font/woff2');
    assert.strictEqual(f.body.slice(0, 4).toString(), 'wOF2', 'a real woff2 file');
    assert.strictEqual((await get('/fonts/press-start-2p-latin-400-normal.woff2?v=1')).status, 200);
    assert.strictEqual((await get('/fonts/press-start-2p-latin-400-normal.woff2', 'POST')).status, 405);
    for (const p of ['/fonts/missing.woff2', '/fonts/../package.json', '/fonts/..%2fpackage.json', '/fonts/..%2f..%2fbridge%2fbridge.woff2',
                     '/fonts/%2e%2e/index.woff2', '/fonts/OFL-Nunito.txt', '/fonts/', '/fonts/sub/x.woff2', '/package.json', '/bridge/bridge.js', '//etc/passwd'])
      assert.strictEqual((await get(p)).status, 404, p);
    const page = await get('/');
    assert.strictEqual(page.status, 200); assert.match(page.type, /text\/html/);
  } finally { b.close(); }
});
