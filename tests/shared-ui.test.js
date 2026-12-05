const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const userId = '10000000-0000-0000-0000-000000000001';
const bookId = '20000000-0000-0000-0000-000000000001';
const root = path.join(__dirname, '..');
const source = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const waitFor = async (condition) => {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('La interfaz no alcanzó el estado esperado.');
};

function setup({ sharingSupported = true } = {}) {
  const dom = new JSDOM(source('index.html'), { url: 'http://localhost:9000/', runScripts: 'outside-only' });
  const w = dom.window, d = w.document;
  const remote = { document: null, role: 'owner', version: 1, saves: 0, invitations: [], conflict: false,
    incoming: [], invitationCalls: 0, invitationError: false, invitationGate: null, noBooks: false,
    bookError: false, socketReady: true, socketCount: 0 };
  let online = true;
  Object.defineProperty(w.navigator, 'onLine', { get: () => online });
  w.scrollTo = () => {};
  w.confirm = () => true;
  const json = (value) => ({ ok: true, status: 200, json: async () => value });
  w.fetch = async (target, options) => {
    const url = new URL(target);
    if (options.method === 'HEAD') return { ok: true, status: 200 };
    if (url.pathname === '/auth/v1/token') return json({ user: { id: userId }, access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600 });
    if (url.pathname === '/auth/v1/logout') return { ok: true, status: 204 };
    if (url.pathname.endsWith('/bolsillo_shared_events')) return json([]);
    if (url.pathname.endsWith('/bolsillo_shared_members')) return json([{ role: remote.role }]);
    if (url.pathname.endsWith('/bolsillo_shared_books')) {
      if (remote.bookError) return { ok: false, status: 403 };
      if (remote.noBooks) return json([]);
      return json(url.searchParams.get('select') === 'id,document,version'
        ? [{ id: bookId, document: remote.document, version: remote.version }]
        : [{ id: bookId, name: remote.document.name, emoji: remote.document.emoji, version: remote.version }]);
    }
    if (url.pathname.endsWith('/bolsillo_my_invitations')) {
      remote.invitationCalls++;
      if (remote.invitationGate) await remote.invitationGate;
      if (remote.invitationError) return { ok: false, status: 403 };
      return json(remote.incoming);
    }
    if (url.pathname.endsWith('/bolsillo_member_directory')) return json([{ user_id: userId, email: 'owner@example.test', role: 'owner', pending: false }]);
    if (url.pathname.endsWith('/bolsillo_invite')) { remote.invitations.push(JSON.parse(options.body)); return { ok: true, status: 204 }; }
    if (url.pathname.endsWith('/bolsillo_save_book')) {
      remote.saves++;
      if (remote.conflict) return { ok: false, status: 409, json: async () => ({ code: '40001' }) };
      remote.document = JSON.parse(options.body).p_document;
      return json(++remote.version);
    }
    throw new Error(`Unexpected mock request: ${url.pathname}`);
  };
  w.WebSocket = class {
    constructor() {
      remote.socketCount++;
      remote.openSocket = () => this.onopen && this.onopen();
      if (remote.socketReady) w.setTimeout(remote.openSocket, 0);
    }
    send(message) {
      const frame = JSON.parse(message);
      if (frame.event === 'phx_join') w.setTimeout(() => {
        if (!this.onmessage) return;
        this.onmessage({ data: JSON.stringify({ topic: frame.topic, event: 'phx_reply', ref: '1', payload: {
          status: 'ok', response: { postgres_changes: [{ id: 12, schema: 'public', table: 'bolsillo_shared_events', event: 'INSERT' }] }
        } }) });
        this.onmessage({ data: JSON.stringify({ topic: frame.topic, event: 'system', payload: { status: 'ok', extension: 'postgres_changes' } }) });
      }, 0);
    }
    close() {}
  };
  if (!sharingSupported) w.WebSocket = undefined;
  for (const file of ['js/calc.js', 'js/store.js', 'js/emoji.js', 'js/charts.js', 'js/supabase-transport.js',
    'js/shared-auth.js', 'js/shared-sync.js', 'js/shared-realtime.js', 'js/shared-workspace.js', 'js/shared-commit.js']) w.eval(source(file));
  const local = w.Bolsillo.Store.newBook('Local', 'GTQ', '📒');
  remote.document = w.Bolsillo.Store.newBook('Remoto', 'GTQ', '📘');
  w.localStorage.setItem('bolsillo.datos.v1', JSON.stringify({ version: 4, activeBook: local.id, books: [local], firstRunGuidePending: false }));
  w.eval(source('js/app.js'));
  return {
    w, d, remote, close: () => w.close(),
    click: (selector) => { const el = d.querySelector(selector); assert.ok(el, `No existe ${selector}`); el.click(); },
    network: (value) => { online = value; w.dispatchEvent(new w.Event(value ? 'online' : 'offline')); }
  };
}

test('los libros locales siguen funcionando si el navegador no admite compartición', () => {
  const app = setup({ sharingSupported: false });
  try {
    app.click('[data-act="tab"][data-k="ajustes"]');
    assert.match(app.d.querySelector('#app').textContent, /compartición no está disponible/);
    app.click('[data-act="tab"][data-k="diario"]');
    app.click('[data-act="newTx"]');
    assert.equal(app.d.querySelector('#modal').hidden, false);
  } finally { app.close(); }
});

async function signIn(app, waitReady = true) {
  const { d, w, click } = app;
  click('[data-act="tab"][data-k="ajustes"]');
  click('[data-act="sharedPanel"]');
  await waitFor(() => d.querySelector('[data-act="sharedLogin"]'));
  click('[data-act="sharedLogin"]');
  const form = d.querySelector('#modal form');
  form.elements.email.value = 'owner@example.test';
  form.elements.password.value = 'test-password';
  form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => d.querySelector('#modal').hidden);
  if (waitReady) await waitFor(() => d.querySelector('[data-shared-state="ready"]'));
}

async function openShared(app) {
  const { d, w, click } = app;
  await signIn(app);
  click('[data-act="sharedPanel"]');
  try { await waitFor(() => d.querySelector('[data-act="sharedOpen"]')); }
  catch (e) { throw new Error(`No se pudo abrir la lista: ${d.querySelector('#modal').textContent}`); }
  click('[data-act="sharedOpen"]');
  await waitFor(() => w.Bolsillo.Store.sharedBook);
}

test('el panel explica cuándo no hay sesión o conexión y no afirma que no haya invitaciones', async () => {
  const app = setup();
  try {
    const { d, click, remote } = app;
    click('[data-act="tab"][data-k="ajustes"]');
    click('[data-act="sharedPanel"]');
    await waitFor(() => d.querySelector('#sharing-panel'));
    assert.match(d.querySelector('#sharing-panel').textContent, /Inicia sesión con la cuenta invitada/);
    click('[data-act="sharedRefresh"]');
    await waitFor(() => d.querySelector('#sharing-panel'));
    assert.equal(remote.invitationCalls, 0);
    app.network(false);
    await waitFor(() => d.querySelector('#sharing-panel'));
    assert.match(d.querySelector('#sharing-panel').textContent, /Inicia sesión con la cuenta invitada/);
    assert.equal(d.querySelector('[data-act="sharedLogin"]'), null);
  } finally { app.close(); }
});

test('actualizar muestra estados vacíos, invitaciones recibidas y errores reales', async () => {
  const app = setup();
  try {
    const { d, click, remote } = app;
    remote.noBooks = true;
    await signIn(app);
    click('[data-act="sharedPanel"]');
    await waitFor(() => d.querySelector('#sharing-panel'));
    assert.match(d.querySelector('#sharing-panel').textContent, /No hay invitaciones pendientes/);
    assert.match(d.querySelector('#sharing-panel').textContent, /compartir una copia del libro/);
    const calls = remote.invitationCalls;
    remote.incoming = [{ id: '30000000-0000-0000-0000-000000000001', book_id: bookId,
      role: 'editor', owner_email: 'owner@example.test', book_name: 'Hogar' }];
    click('[data-act="sharedRefresh"]');
    await waitFor(() => d.querySelector('[data-act="sharedAccept"]'));
    assert.equal(remote.invitationCalls, calls + 1);
    assert.match(d.querySelector('#sharing-panel').textContent, /Hogar.*Edición.*Aceptar/s);
    remote.bookError = true;
    click('[data-act="sharedRefresh"]');
    await waitFor(() => d.querySelector('#sharing-panel'));
    assert.match(d.querySelector('#sharing-panel').textContent, /No se pudieron consultar los libros/);
    assert.ok(d.querySelector('[data-act="sharedAccept"]'));
    remote.bookError = false;
    remote.invitationError = true;
    click('[data-act="sharedRefresh"]');
    await waitFor(() => d.querySelector('#sharing-panel'));
    assert.match(d.querySelector('#sharing-panel').textContent, /No se pudieron consultar las invitaciones/);
    assert.doesNotMatch(d.querySelector('#sharing-panel').textContent, /No hay invitaciones pendientes/);
    app.network(false);
    await waitFor(() => d.querySelector('#sharing-panel') && d.querySelector('#sharing-panel').textContent.includes('Sin conexión'));
    assert.match(d.querySelector('#sharing-panel').textContent, /Sin conexión: no se pueden consultar invitaciones/);
    assert.equal(d.querySelector('[data-act="sharedAccept"]'), null);
  } finally { app.close(); }
});

test('muestra la carga y no reabre el panel si se cierra durante la consulta', async () => {
  const app = setup();
  try {
    const { d, click, remote } = app;
    await signIn(app);
    let finish;
    remote.invitationGate = new Promise((resolve) => { finish = resolve; });
    click('[data-act="sharedPanel"]');
    await waitFor(() => d.querySelector('#shared-loading'));
    await waitFor(() => remote.invitationCalls > 0);
    assert.match(d.querySelector('#shared-loading').textContent, /Consultando/);
    click('#shared-loading [data-act="closeModal"]');
    finish();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(d.querySelector('#modal').hidden, true);
    assert.equal(d.querySelector('#sharing-panel'), null);
  } finally { app.close(); }
});

test('perder conexión durante la consulta deja de cargar y descarta la respuesta tardía', async () => {
  const app = setup();
  try {
    const { d, click, remote } = app;
    await signIn(app);
    let finish;
    remote.invitationGate = new Promise((resolve) => { finish = resolve; });
    remote.incoming = [{ id: '30000000-0000-0000-0000-000000000001', book_id: bookId,
      role: 'reader', owner_email: 'owner@example.test', book_name: 'Hogar' }];
    click('[data-act="sharedPanel"]');
    await waitFor(() => remote.invitationCalls > 0);
    app.network(false);
    await waitFor(() => d.querySelector('#sharing-panel'));
    assert.match(d.querySelector('#sharing-panel').textContent, /Sin conexión: no se pueden consultar invitaciones/);
    finish();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(d.querySelector('[data-act="sharedAccept"]'), null);
  } finally { app.close(); }
});

test('el panel consulta invitaciones cuando termina la conexión mientras está abierto', async () => {
  const app = setup();
  try {
    const { d, click, remote } = app;
    remote.socketReady = false;
    await signIn(app, false);
    click('[data-act="sharedPanel"]');
    await waitFor(() => d.querySelector('#sharing-panel'));
    assert.match(d.querySelector('#sharing-panel').textContent, /Aún no se han consultado las invitaciones/);
    assert.equal(remote.invitationCalls, 0);
    const sockets = remote.socketCount;
    click('[data-act="sharedRefresh"]');
    await waitFor(() => d.querySelector('#sharing-panel'));
    assert.equal(remote.socketCount, sockets + 1);
    remote.openSocket();
    await waitFor(() => d.querySelector('#sharing-panel') && d.querySelector('#sharing-panel').textContent.includes('No hay invitaciones pendientes'));
    assert.equal(remote.invitationCalls, 1);
  } finally { app.close(); }
});

test('la interfaz guarda solo el libro compartido y bloquea offline y lector', async () => {
  const app = setup();
  try {
    await openShared(app);
    const { d, w, click, remote } = app;
    await waitFor(() => d.querySelector('.top').textContent.includes('Edición'));
    click('[data-act="newTx"]');
    click('[data-act="txType"][data-k="income"]');
    click('[data-act="key"][data-k="1"]');
    click('[data-act="txSave"]');
    await waitFor(() => remote.document.txs.length === 1);
    assert.equal(JSON.parse(w.localStorage.getItem('bolsillo.datos.v1')).books[0].txs.length, 0);
    app.network(false);
    click('[data-act="newTx"]');
    assert.equal(d.querySelector('#modal').hidden, true);
    assert.equal(remote.saves, 1);
    remote.role = 'reader';
    app.network(true);
    click('[data-act="tab"][data-k="ajustes"]');
    await waitFor(() => d.querySelector('[data-shared-state="ready"]'));
    click('[data-act="tab"][data-k="diario"]');
    assert.ok(d.querySelector('.top').textContent.includes('Solo lectura'));
    click('[data-act="newTx"]');
    assert.equal(d.querySelector('#modal').hidden, true);
    click('[data-act="tab"][data-k="cuentas"]');
    click('[data-act="newAccount"]');
    assert.equal(d.querySelector('#modal').hidden, true);
    click('[data-act="tab"][data-k="planes"]');
    for (const action of ['recurrenceNew', 'budgetTotal', 'goalNew']) {
      click(`[data-act="${action}"]`);
      assert.equal(d.querySelector('#modal').hidden, true);
    }
    assert.equal(remote.saves, 1);
  } finally { app.close(); }
});

test('un formulario abierto antes de perder conexión no puede guardar', async () => {
  const app = setup();
  try {
    await openShared(app);
    const { d, click, remote } = app;
    await waitFor(() => d.querySelector('.top').textContent.includes('Edición'));
    click('[data-act="newTx"]');
    click('[data-act="txType"][data-k="income"]');
    click('[data-act="key"][data-k="1"]');
    app.network(false);
    click('[data-act="txSave"]');
    assert.equal(remote.saves, 0);
    assert.equal(remote.document.txs.length, 0);
  } finally { app.close(); }
});

test('la interfaz conserva borrador tras conflicto y permite invitar como propietario', async () => {
  const app = setup();
  try {
    await openShared(app);
    const { d, w, click, remote } = app;
    await waitFor(() => d.querySelector('.top').textContent.includes('Edición'));
    click('[data-act="tab"][data-k="ajustes"]');
    click('[data-act="sharedPanel"]');
    await waitFor(() => d.querySelector('[data-act="sharedMembers"]'));
    click('[data-act="sharedMembers"]');
    await waitFor(() => d.querySelector('[data-act="sharedInvite"]'));
    click('[data-act="sharedInvite"]');
    const invite = d.querySelector('#modal form');
    invite.elements.email.value = 'reader@example.test';
    invite.elements.role.value = 'reader';
    invite.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await waitFor(() => remote.invitations.length === 1);
    assert.equal(remote.invitations[0].p_role, 'reader');
    remote.conflict = true;
    click('[data-act="tab"][data-k="diario"]');
    click('[data-act="newTx"]');
    click('[data-act="txType"][data-k="income"]');
    click('[data-act="key"][data-k="1"]');
    click('[data-act="txSave"]');
    await waitFor(() => remote.saves === 1);
    await waitFor(() => [...Array(w.localStorage.length).keys()].some((i) => w.localStorage.key(i).endsWith('.draft')));
    assert.equal(remote.document.txs.length, 0);
    assert.equal(JSON.parse(w.localStorage.getItem('bolsillo.datos.v1')).books[0].txs.length, 0);
  } finally { app.close(); }
});
