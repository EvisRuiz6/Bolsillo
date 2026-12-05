const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '..');
const source = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const waitFor = async (condition) => {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('El portal no alcanzó el estado esperado.');
};

function setup({ allowed = false, missing = false } = {}) {
  const dom = new JSDOM(source('admin.html'), { url: 'https://localhost/admin.html', runScripts: 'outside-only' });
  const w = dom.window, d = w.document;
  const state = { allowed, missing, paths: [], gate: null };
  const json = (value) => ({ ok: true, status: 200, json: async () => value });
  w.fetch = async (target) => {
    const url = new URL(target);
    state.paths.push(url.pathname);
    if (url.pathname === '/auth/v1/token') return json({
      user: { id: '10000000-0000-0000-0000-000000000001' },
      access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600
    });
    if (url.pathname === '/auth/v1/logout') return { ok: true, status: 204 };
    if (url.pathname.endsWith('/bolsillo_is_administrator')) {
      if (state.missing) return { ok: false, status: 404, json: async () => ({ code: 'PGRST202' }) };
      return json(state.allowed);
    }
    if (url.pathname.endsWith('/bolsillo_administrator_users')) {
      if (state.gate) await state.gate;
      return json([{ user_id: '10000000-0000-0000-0000-000000000002', email: '<script>evil</script>',
        confirmed: true, created_at: '2026-01-01' }]);
    }
    throw new Error('Unexpected request');
  };
  for (const file of ['js/supabase-transport.js', 'js/shared-auth.js', 'js/admin.js']) w.eval(source(file));
  return { w, d, state, close: () => w.close() };
}
async function login(app) {
  const form = app.d.querySelector('#login');
  form.elements.email.value = 'user@example.test';
  form.elements.password.value = 'password';
  form.dispatchEvent(new app.w.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => !app.d.querySelector('#session-section').hidden);
  await waitFor(() => !app.d.querySelector('#check-access').disabled);
}

test('sin autorización del servidor no muestra cuentas ni controles administrativos', async () => {
  for (const missing of [false, true]) {
    const app = setup({ missing });
    try {
      await login(app);
      assert.equal(app.d.querySelector('#admin-section').hidden, true);
      assert.equal(app.state.paths.some((p) => p.endsWith('/bolsillo_administrator_users')), false);
      assert.equal(app.d.querySelector('#login').elements.password.value, '');
      if (missing) assert.match(app.d.querySelector('#access-status').textContent, /No se pudo verificar/);
      else assert.match(app.d.querySelector('#access-status').textContent, /no tiene acceso administrativo/);
      assert.equal(app.state.paths.some((p) => p.includes('shared_books')), false);
    } finally { app.close(); }
  }
});

test('consulta autorizada presenta texto seguro y descarta respuestas tras cerrar sesión', async () => {
  const app = setup({ allowed: true });
  try {
    await login(app);
    assert.equal(app.d.querySelector('#admin-section').hidden, false);
    app.d.querySelector('#load-users').click();
    await waitFor(() => app.d.querySelector('#users').textContent.includes('evil'));
    assert.equal(app.d.querySelector('#users script'), null);
    let finish;
    app.state.gate = new Promise((resolve) => { finish = resolve; });
    app.d.querySelector('#load-users').click();
    await waitFor(() => app.d.querySelector('#users-status').textContent.includes('Consultando'));
    app.d.querySelector('#logout').click();
    finish();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(app.d.querySelector('#admin-section').hidden, true);
    assert.equal(app.d.querySelector('#users').textContent, '');
  } finally { app.close(); }
});

test('descarta consultas anteriores al volver a comprobar permisos, incluso si fallan', async () => {
  for (const fail of [false, true]) {
    const app = setup({ allowed: true });
    try {
      await login(app);
      let finish, reject;
      app.state.gate = new Promise((resolve, rejectPromise) => { finish = resolve; reject = rejectPromise; });
      app.d.querySelector('#load-users').click();
      await waitFor(() => app.d.querySelector('#users-status').textContent.includes('Consultando'));
      app.d.querySelector('#check-access').click();
      await waitFor(() => !app.d.querySelector('#check-access').disabled);
      if (fail) reject(new Error('Respuesta obsoleta'));
      else finish();
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(app.d.querySelector('#admin-section').hidden, false);
      assert.equal(app.d.querySelector('#users').textContent, '');
      assert.equal(app.d.querySelector('#error').textContent, '');
      app.state.gate = null;
      app.d.querySelector('#load-users').click();
      await waitFor(() => app.d.querySelector('#users').textContent.includes('evil'));
    } finally { app.close(); }
  }
});

test('revocar permisos oculta la sección y descarta cuentas pendientes', async () => {
  const app = setup({ allowed: true });
  try {
    await login(app);
    let finish;
    app.state.gate = new Promise((resolve) => { finish = resolve; });
    app.d.querySelector('#load-users').click();
    await waitFor(() => app.d.querySelector('#users-status').textContent.includes('Consultando'));
    app.state.allowed = false;
    app.d.querySelector('#check-access').click();
    await waitFor(() => !app.d.querySelector('#check-access').disabled);
    finish();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(app.d.querySelector('#admin-section').hidden, true);
    assert.equal(app.d.querySelector('#users').textContent, '');
    assert.match(app.d.querySelector('#access-status').textContent, /no tiene acceso administrativo/);
  } finally { app.close(); }
});
