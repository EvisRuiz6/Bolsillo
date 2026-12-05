const test = require('node:test');
const assert = require('node:assert/strict');
const SharedBook = require('../js/shared-sync.js');

const userId = '10000000-0000-0000-0000-000000000001';
const otherId = '10000000-0000-0000-0000-000000000002';
const bookId = '20000000-0000-0000-0000-000000000001';
const storage = () => {
  const data = new Map();
  return { getItem: (key) => data.get(key) || null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
};
const make = (extra = {}) => {
  const transport = {
    load: async () => ({ id: bookId, role: 'editor', version: 1, document: { name: 'Original' } }),
    save: async (id, version) => version + 1
  };
  return new SharedBook({ userId, bookId, transport, storage: storage(), online: () => true,
    validate: (book) => book && typeof book.name === 'string', ...extra });
};

test('edición compartida requiere conexión y rol autorizado', async () => {
  let online = true, saves = 0;
  const cache = storage();
  const transport = {
    load: async () => ({ id: bookId, role: 'editor', version: 1, document: { name: 'Original' } }),
    save: async () => { saves++; return 2; }
  };
  const session = make({ storage: cache, online: () => online, transport });
  await session.open();
  assert.equal(session.canEdit(), true);
  online = false;
  assert.equal(session.canEdit(), false);
  await assert.rejects(session.save({ name: 'Sin conexión' }), { code: 'offline' });
  assert.equal(saves, 0);
  const offline = make({ storage: cache, online: () => false });
  assert.equal((await offline.open()).document.name, 'Original');
  assert.equal(offline.canEdit(), false);
  const other = make({ storage: cache, online: () => false, userId: otherId });
  await assert.rejects(other.open(), { code: 'offline' });
  const reader = make({ transport: { ...transport, load: async () => ({ id: bookId, role: 'reader', version: 1, document: { name: 'Original' } }) } });
  await reader.open();
  await assert.rejects(reader.save({ name: 'No' }), { code: 'readonly' });
  assert.equal(saves, 0);
});

test('conflictos y resultados inciertos conservan borrador sin sobrescribir', async () => {
  const conflict = Object.assign(new Error('Conflicto'), { code: 'conflict' });
  const session = make({ transport: {
    load: async () => ({ id: bookId, role: 'editor', version: 2, document: { name: 'Remoto' } }),
    save: async () => { throw conflict; }
  } });
  await session.open();
  await assert.rejects(session.save({ name: 'Mi cambio' }), { code: 'conflict' });
  assert.equal(session.snapshot().document.name, 'Remoto');
  assert.equal(session.pendingDraft().name, 'Mi cambio');
  await assert.rejects(session.reload(), { code: 'draft' });
  assert.equal((await session.reload(true)).document.name, 'Remoto');
  assert.equal(session.pendingDraft(), null);
});

test('el borrador sobrevive al reinicio y solo se descarta explícitamente', async () => {
  const cache = storage();
  const transport = {
    load: async () => ({ id: bookId, role: 'editor', version: 1, document: { name: 'Original' } }),
    save: async () => { throw Object.assign(new Error('Conflicto'), { code: 'conflict' }); }
  };
  const session = make({ storage: cache, transport });
  await session.open();
  await assert.rejects(session.save({ name: 'Sin guardar' }), { code: 'conflict' });
  const reopened = make({ storage: cache, transport });
  await reopened.open();
  assert.equal(reopened.pendingDraft().name, 'Sin guardar');
  await assert.rejects(reopened.reload(), { code: 'draft' });
  await reopened.reload(true);
  const after = make({ storage: cache, transport, online: () => false });
  await after.open();
  assert.equal(after.pendingDraft(), null);
});

test('revocación durante una operación no restaura la copia ni el acceso', async () => {
  let resolveSave;
  const cache = storage();
  const session = make({ storage: cache, transport: {
    load: async () => ({ id: bookId, role: 'editor', version: 1, document: { name: 'Original' } }),
    save: async () => new Promise((resolve) => { resolveSave = resolve; })
  } });
  await session.open();
  const pending = session.save({ name: 'Cambio' });
  session.revoke();
  resolveSave(2);
  await assert.rejects(pending, { code: 'revoked' });
  assert.equal(session.snapshot(), null);
  assert.equal(session.pendingDraft(), null);
  assert.equal(session.canEdit(), false);
  const offline = make({ storage: cache, online: () => false });
  await assert.rejects(offline.open(), { code: 'offline' });
});

test('cambio remoto durante un guardado exige recargar antes de editar', async () => {
  let resolveSave;
  const session = make({ transport: {
    load: async () => ({ id: bookId, role: 'editor', version: 1, document: { name: 'Original' } }),
    save: async () => new Promise((resolve) => { resolveSave = resolve; })
  } });
  await session.open();
  const pending = session.save({ name: 'Cambio' });
  session.changed();
  resolveSave(2);
  await pending;
  assert.equal(session.canEdit(), false);
  await assert.rejects(session.save({ name: 'Otro' }), { code: 'stale' });
});

test('las copias offline quedan aisladas por proyecto y usuario', async () => {
  const cache = storage();
  const transport = {
    url: 'https://one.supabase.co',
    load: async () => ({ id: bookId, role: 'editor', version: 1, document: { name: 'Uno' } })
  };
  await make({ storage: cache, transport }).open();
  const other = make({ storage: cache, online: () => false, transport: { ...transport, url: 'https://two.supabase.co' } });
  await assert.rejects(other.open(), { code: 'offline' });
});
