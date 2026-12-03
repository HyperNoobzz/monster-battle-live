// Monster Battle Live — the desktop app's game data (settings, username, viewer memory, gift
// pictures) as one JSON file in Electron's userData folder.
// The page's localStorage belongs to its origin (http://127.0.0.1:<port>), so it is lost
// whenever the app has to use another port; this file is not.
// Writes are debounced and atomic (temp file + rename). A corrupt file is kept aside as
// <name>.corrupt-<time> and the app starts with empty data instead of failing.
const fs = require('fs');
const path = require('path');

function createStore(file, { delay = 1000, log = () => {} } = {}) {
  let data = {};
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
    else throw new Error('not a JSON object');
  } catch (e) {
    if (e.code !== 'ENOENT') {
      log(`[store] could not read ${file}: ${e.message}; starting with empty data`);
      try { fs.renameSync(file, `${file}.corrupt-${Date.now()}`); } catch (e2) {}
    }
  }
  let timer = null;
  function flush() {
    clearTimeout(timer); timer = null;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    } catch (e) { log(`[store] could not save ${file}: ${e.message}`); }
  }
  function schedule() { if (!timer) timer = setTimeout(flush, delay); }
  return {
    all: () => data,
    get: k => data[k],
    set(k, v) { k = String(k); if (v === undefined) delete data[k]; else data[k] = v; schedule(); },
    remove(k) { delete data[String(k)]; schedule(); },
    flush,
    pending: () => !!timer,
  };
}

module.exports = { createStore };
