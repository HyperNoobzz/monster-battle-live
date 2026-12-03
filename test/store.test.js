// Desktop game-data store: survives restarts, debounces writes, tolerates a corrupt file.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../desktop/store');

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mbstore-')), 'game-data.json');

test('values survive a restart; writes are debounced', async () => {
  const file = tmpFile();
  const a = createStore(file, { delay: 50 });
  a.set('mb_settings', { lang: 'en', roundSecs: 45 });
  a.set('mb_tiktokUser', 'streamer');
  assert.ok(a.pending(), 'write is scheduled');
  assert.ok(!fs.existsSync(file), 'not written at once');
  await new Promise(r => setTimeout(r, 120));
  const b = createStore(file);
  assert.deepStrictEqual(b.get('mb_settings'), { lang: 'en', roundSecs: 45 });
  assert.strictEqual(b.get('mb_tiktokUser'), 'streamer');
  b.remove('mb_tiktokUser'); b.flush();
  assert.strictEqual(createStore(file).get('mb_tiktokUser'), undefined);
});

test('a corrupt file is set aside and the app starts with empty data', () => {
  const file = tmpFile();
  fs.writeFileSync(file, '{"mb_settings": {"lang": "en"');   // cut off mid-write
  const logs = [];
  const s = createStore(file, { log: m => logs.push(m) });
  assert.deepStrictEqual(s.all(), {});
  assert.ok(logs.length && /could not read/.test(logs[0]));
  assert.ok(fs.readdirSync(path.dirname(file)).some(f => f.startsWith('game-data.json.corrupt-')), 'kept aside');
  s.set('mb_x', 1); s.flush();
  assert.strictEqual(createStore(file).get('mb_x'), 1);
  fs.writeFileSync(file, '[1,2]');                             // valid JSON, wrong shape
  assert.deepStrictEqual(createStore(file, { log: () => {} }).all(), {});
});
