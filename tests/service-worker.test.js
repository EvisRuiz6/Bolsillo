const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('el service worker conserva otras cachés y utiliza solo la caché actual', async () => {
  const handlers = {}, deleted = [], opened = [], files = [];
  const cache = {
    addAll: async (entries) => { files.push(...entries); },
    match: async (request) => request.url.endsWith('/index.html') ? 'offline' : undefined
  };
  const caches = {
    open: async (name) => { opened.push(name); return cache; },
    keys: async () => ['bolsillo-v11', 'bolsillo-v12', 'otra-app-v1'],
    delete: async (name) => { deleted.push(name); }
  };
  const self = { location: { origin: 'https://example.test' }, addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting: async () => {}, clients: { claim: async () => {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'),
    { self, caches, URL, fetch: async () => 'network' });
  let pending;
  handlers.install({ waitUntil: (promise) => { pending = promise; } });
  await pending;
  for (const file of files) {
    const relative = file === './' ? 'index.html' : file;
    assert.ok(fs.existsSync(path.join(__dirname, '..', relative)), `Falta ${relative}`);
  }
  handlers.activate({ waitUntil: (promise) => { pending = promise; } });
  await pending;
  assert.deepEqual(deleted, ['bolsillo-v11']);
  handlers.fetch({ request: { method: 'GET', url: 'https://example.test/index.html' },
    respondWith: (promise) => { pending = promise; } });
  assert.equal(await pending, 'offline');
  handlers.fetch({ request: { method: 'GET', url: 'https://example.test/admin.html' },
    respondWith: (promise) => { pending = promise; } });
  assert.equal(await pending, 'network');
  assert.ok(opened.every((name) => name === 'bolsillo-v12'));
});
