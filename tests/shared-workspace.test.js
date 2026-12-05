const test = require('node:test');
const assert = require('node:assert/strict');
const Workspace = require('../js/shared-workspace.js');
const SharedBook = require('../js/shared-sync.js');

const userId = '10000000-0000-0000-0000-000000000001';
const otherId = '10000000-0000-0000-0000-000000000002';
const bookId = '20000000-0000-0000-0000-000000000001';
const eventId = '30000000-0000-0000-0000-000000000001';
const url = 'https://project.supabase.co';
const storage = () => {
  const data = new Map();
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] || null,
    getItem: (key) => data.get(key) || null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key)
  };
};
const make = (extra = {}) => new Workspace({ url, publicKey: 'sb_publishable_example',
  fetch: async () => ({ ok: true, status: 204 }), storage: storage(), online: () => true,
  WebSocket: class {}, validate: (d) => d && typeof d.name === 'string', onChange: () => {}, ...extra });

test('no intenta autenticar cuando el esquema no está disponible', async () => {
  const calls = [];
  const workspace = make({ fetch: async (url, opts) => { calls.push([url, opts.method]); return { ok: false, status: 404 }; } });
  await assert.rejects(workspace.signIn('person@example.test', 'password'), { code: 'setup' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], 'HEAD');
});

test('offline permite leer copia pero rechaza todo guardado', async () => {
  const cache = storage();
  const transport = { url, load: async () => ({ id: bookId, role: 'editor', version: 1, document: { name: 'Remoto' } }) };
  await new SharedBook({ userId, bookId, storage: cache, transport, online: () => true, validate: (d) => !!d.name }).open();
  cache.setItem(`bolsillo.shared.account.v1.${url}`, userId);
  const workspace = make({ storage: cache, online: () => false });
  assert.deepEqual(await workspace.listBooks(), [{ id: bookId, name: 'Remoto', emoji: '📒' }]);
  assert.equal((await workspace.open(bookId)).document.name, 'Remoto');
  assert.equal(workspace.canEdit(), false);
  await assert.rejects(workspace.save({ name: 'No' }), { code: 'readonly' });
});

test('al reconectar procesa revocación, elimina caché y cierra el libro', async () => {
  const cache = storage(), acknowledged = [];
  const workspace = make({ storage: cache });
  workspace.userId = userId;
  workspace.connected = true;
  workspace.transport = {
    url, load: async () => ({ id: bookId, role: 'editor', version: 1, document: { name: 'Remoto' } }),
    membership: async () => 'editor',
    listEvents: async () => [{ id: eventId, book_id: bookId, kind: 'revoked' }],
    acknowledge: async (id) => acknowledged.push(id)
  };
  workspace.ready = true;
  await workspace.open(bookId);
  assert.deepEqual(workspace.cachedIds(), [bookId]);
  await workspace.synchronize();
  assert.equal(workspace.book, null);
  assert.deepEqual(workspace.cachedIds(), []);
  assert.deepEqual(acknowledged, [eventId]);
});

test('cambio de cuenta no elimina borradores sin resolver', async () => {
  const cache = storage();
  cache.setItem(`bolsillo.shared.account.v1.${url}`, userId);
  cache.setItem(`bolsillo.shared.v2.${url}.${userId}.${bookId}.draft`, JSON.stringify({ name: 'Pendiente' }));
  const calls = [];
  const workspace = make({ storage: cache, fetch: async (endpoint) => {
    calls.push(endpoint);
    if (endpoint.includes('grant_type=password')) return { ok: true, status: 200, json: async () => ({
      user: { id: otherId }, access_token: 'access', refresh_token: 'refresh', expires_in: 3600
    }) };
    return { ok: true, status: 204 };
  } });
  await assert.rejects(workspace.signIn('other@example.test', 'password'), { code: 'draft' });
  assert.equal(cache.getItem(`bolsillo.shared.account.v1.${url}`), userId);
  assert.ok(cache.getItem(`bolsillo.shared.v2.${url}.${userId}.${bookId}.draft`));
  assert.equal(workspace.auth.userId(), null);
  assert.ok(calls.some((endpoint) => endpoint.endsWith('/auth/v1/logout')));
});

test('reconexión comprueba el rol antes de volver a permitir edición', async () => {
  let role = 'editor';
  const workspace = make();
  workspace.userId = userId;
  workspace.connected = true;
  workspace.ready = true;
  workspace.transport = {
    url, listEvents: async () => [], acknowledge: async () => {},
    membership: async () => role,
    load: async () => ({ id: bookId, role, version: 1, document: { name: 'Remoto' } }),
    save: async () => 2
  };
  await workspace.open(bookId);
  assert.equal(workspace.canEdit(), true);
  workspace.book.changed();
  workspace.ready = false;
  assert.equal(workspace.canEdit(), false);
  role = 'reader';
  await workspace.synchronize();
  assert.equal(workspace.book.snapshot().role, 'reader');
  assert.equal(workspace.canEdit(), false);
  await assert.rejects(workspace.save({ name: 'No' }), { code: 'readonly' });
});

test('revocación atendida en otro dispositivo también limpia copias al reconectar', async () => {
  const cache = storage();
  const workspace = make({ storage: cache });
  workspace.userId = userId;
  workspace.connected = true;
  cache.setItem(`${workspace.cachePrefix()}${bookId}`, 'copia');
  workspace.transport = { membership: async () => null, listEvents: async () => [], acknowledge: async () => {} };
  await workspace.synchronize();
  assert.deepEqual(workspace.cachedIds(), []);
  assert.equal(workspace.ready, true);
});

test('al cerrar sesión se eliminan únicamente copias de esa cuenta', async () => {
  const cache = storage();
  const workspace = make({ storage: cache });
  workspace.userId = userId;
  cache.setItem(workspace.accountKey, userId);
  cache.setItem(`${workspace.cachePrefix(userId)}${bookId}`, 'copia');
  cache.setItem(`${workspace.cachePrefix(otherId)}${bookId}`, 'otra copia');
  await workspace.signOut();
  assert.equal(cache.getItem(`${workspace.cachePrefix(userId)}${bookId}`), null);
  assert.equal(cache.getItem(`${workspace.cachePrefix(otherId)}${bookId}`), 'otra copia');
  assert.equal(cache.getItem(workspace.accountKey), null);
});

test('una carga tardía no vuelve a abrir un libro después de cambiar de cuenta', async () => {
  let resolveLoad;
  const workspace = make();
  workspace.userId = userId;
  workspace.ready = true;
  workspace.connected = true;
  workspace.transport = { url, load: () => new Promise((resolve) => { resolveLoad = resolve; }) };
  const opening = workspace.open(bookId);
  workspace.stopRealtime();
  workspace.closeBook();
  workspace.userId = otherId;
  resolveLoad({ id: bookId, role: 'editor', version: 1, document: { name: 'Remoto' } });
  await assert.rejects(opening, { code: 'cancelled' });
  assert.equal(workspace.book, null);
  assert.equal(workspace.storage.getItem(`${workspace.cachePrefix(userId)}${bookId}`), null);
});

test('cierra la sesión en memoria aun si falla la limpieza del almacenamiento', async () => {
  const cache = storage();
  let logout = false, notified = false;
  const workspace = make({ storage: cache, onChange: () => { notified = true; }, fetch: async (target) => {
    if (target.endsWith('/auth/v1/logout')) logout = true;
    return { ok: true, status: 204 };
  } });
  workspace.userId = userId;
  workspace.auth.session = { userId, access: 'token', refresh: 'refresh', expiresAt: 999999999 };
  cache.setItem(`${workspace.cachePrefix()}${bookId}`, 'copia');
  cache.removeItem = () => { throw new Error('Storage failure'); };
  await assert.rejects(workspace.signOut(), { code: 'storage' });
  assert.equal(workspace.auth.userId(), null);
  assert.equal(workspace.userId, null);
  assert.equal(logout, true);
  assert.equal(notified, true);
});

test('revocación oculta el libro incluso si falla borrar su caché', async () => {
  const cache = storage();
  const workspace = make({ storage: cache });
  workspace.userId = userId;
  workspace.connected = true;
  workspace.ready = true;
  workspace.transport = {
    url, load: async () => ({ id: bookId, role: 'editor', version: 1, document: { name: 'Remoto' } }),
    membership: async () => null, listEvents: async () => []
  };
  await workspace.open(bookId);
  cache.removeItem = () => { throw new Error('Storage failure'); };
  await workspace.synchronize();
  assert.equal(workspace.book, null);
  assert.equal(workspace.ready, false);
  assert.equal(workspace.lastError, 'Storage failure');
});
