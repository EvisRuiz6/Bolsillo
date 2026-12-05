const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file));

function pngSize(file) {
  const data = read(file);
  assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

test('los iconos instalables existen y se almacenan para uso offline', async () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const regular = manifest.icons.filter((icon) => icon.purpose === 'any');
  const maskable = manifest.icons.filter((icon) => icon.purpose === 'maskable');
  assert.deepEqual(regular.map((icon) => icon.sizes), ['192x192', '512x512']);
  assert.equal(maskable.length, 1);
  assert.equal(maskable[0].sizes, '512x512');
  for (const icon of manifest.icons) {
    const [width, height] = icon.sizes.split('x').map(Number);
    assert.equal(icon.type, 'image/png');
    assert.deepEqual(pngSize(icon.src), [width, height]);
  }
  assert.deepEqual(pngSize('icons/apple-touch-icon.png'), [180, 180]);

  const handlers = {};
  let cached = [];
  const self = { addEventListener: (type, handler) => { handlers[type] = handler; }, skipWaiting: () => {} };
  const caches = { open: async () => ({ addAll: async (files) => { cached = [...files]; } }) };
  vm.runInNewContext(read('sw.js').toString(), { self, caches });
  let installation;
  handlers.install({ waitUntil: (promise) => { installation = promise; } });
  await installation;
  for (const icon of [...manifest.icons.map((item) => item.src), 'icons/apple-touch-icon.png'])
    assert.ok(cached.includes(icon), `${icon} no está en la caché`);
});
