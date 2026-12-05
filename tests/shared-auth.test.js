const test = require('node:test');
const assert = require('node:assert/strict');
const SharedAuth = require('../js/shared-auth.js');

const userId = '10000000-0000-0000-0000-000000000001';
const session = (access = 'access', refresh = 'refresh', expires = 3600, id = userId) =>
  ({ user: { id }, access_token: access, refresh_token: refresh, expires_in: expires });
const response = (data) => ({ ok: true, status: 200, json: async () => data });
const create = (fetch, now = () => 0) => new SharedAuth({
  url: 'https://project.supabase.co', publicKey: 'sb_publishable_example', fetch, now
});

test('inicia sesión y renueva una sola vez sin persistir credenciales', async () => {
  let time = 0, calls = 0;
  const auth = create(async (url, opts) => {
    calls++;
    assert.equal(opts.redirect, 'error');
    assert.ok(url.startsWith('https://project.supabase.co/auth/v1/'));
    return response(calls === 1 ? session('first', 'secret', 10) : session('next', 'new-secret'));
  }, () => time);
  assert.equal(await auth.signIn('person@example.test', 'password'), userId);
  const [first, second] = await Promise.all([auth.token(), auth.token()]);
  assert.equal(first, 'next');
  assert.equal(second, 'next');
  assert.equal(calls, 2);
  time += 1000;
  assert.equal(await auth.token(), 'next');
  assert.equal(calls, 2);
});

test('no restaura sesión si se cierra mientras está renovándose', async () => {
  let resolveRefresh;
  const auth = create(async (url) => {
    if (url.includes('grant_type=password')) return response(session('first', 'refresh', 1));
    if (url.includes('grant_type=refresh_token')) return new Promise((resolve) => { resolveRefresh = resolve; });
    return { ok: true, status: 204 };
  });
  await auth.signIn('person@example.test', 'password');
  const pending = auth.token();
  await auth.signOut();
  resolveRefresh(response(session()));
  await assert.rejects(pending, { code: 'auth' });
  assert.equal(auth.userId(), null);
});

test('rechaza claves secretas y no expone errores remotos', async () => {
  assert.throws(() => new SharedAuth({ url: 'https://project.supabase.co', publicKey: 'sb_secret_no', fetch: async () => {} }), { code: 'invalid' });
  const auth = create(async () => ({ ok: false, status: 400, json: async () => ({ message: 'datos sensibles' }) }));
  await assert.rejects(auth.signIn('person@example.test', 'bad'), { code: 'auth', message: 'No se pudo autenticar la cuenta.' });
  assert.equal(auth.userId(), null);
});

test('el registro simulado no guarda tokens ni inicia sesión automáticamente', async () => {
  const auth = create(async (url, opts) => {
    assert.ok(url.endsWith('/auth/v1/signup'));
    assert.equal(JSON.parse(opts.body).email, 'person@example.test');
    return response(session());
  });
  await auth.signUp('person@example.test', 'password');
  assert.equal(auth.userId(), null);
});
