const test = require('node:test');
const assert = require('node:assert/strict');
const commitShared = require('../js/shared-commit.js');

const setup = (editable = true) => {
  const store = { state: { books: [{ name: 'Local' }] }, sharedBook: { name: 'Remoto' } };
  store.lastSaved = JSON.stringify(store.state);
  const snapshot = { document: { name: 'Remoto' } };
  const book = { snapshot: () => snapshot };
  let saves = 0;
  const workspace = { book, canEdit: () => editable, save: async (document) => { saves++; return { document }; } };
  const notices = [];
  const run = () => commitShared({ store, workspace, validateChange: () => null, notify: (s) => notices.push(s), render: () => {} });
  return { store, workspace, notices, run, saves: () => saves };
};

test('revierte cualquier mutación local cuando está abierto un libro compartido', () => {
  const t = setup();
  t.store.state.books[0].name = 'Modificado';
  t.store.sharedBook.name = 'Modificado';
  t.run();
  assert.equal(t.store.state.books[0].name, 'Local');
  assert.equal(t.store.sharedBook.name, 'Remoto');
  assert.equal(t.saves(), 0);
});

test('bloquea cambios sin permiso y envía solo el documento con permiso', async () => {
  const readonly = setup(false);
  readonly.store.sharedBook.name = 'Cambio';
  readonly.run();
  assert.equal(readonly.saves(), 0);
  assert.equal(readonly.store.sharedBook.name, 'Remoto');
  const editing = setup();
  editing.store.sharedBook.name = 'Cambio';
  editing.run();
  assert.equal(editing.store.sharedBook.name, 'Remoto');
  await Promise.resolve();
  assert.equal(editing.saves(), 1);
  assert.equal(editing.store.sharedBook.name, 'Cambio');
});

test('una respuesta tardía nunca reemplaza otro libro abierto', async () => {
  const t = setup();
  let finish;
  t.workspace.save = () => new Promise((resolve) => { finish = resolve; });
  t.store.sharedBook.name = 'Cambio';
  t.run();
  t.workspace.book = { snapshot: () => ({ document: { name: 'Otro' } }) };
  t.store.sharedBook = { name: 'Otro' };
  finish({ document: { name: 'Cambio' } });
  await Promise.resolve();
  assert.equal(t.store.sharedBook.name, 'Otro');
});
