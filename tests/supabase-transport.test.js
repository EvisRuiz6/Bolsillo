const test = require('node:test');
const assert = require('node:assert/strict');
const Transport = require('../js/supabase-transport.js');

const userId = '10000000-0000-0000-0000-000000000001';
const bookId = '20000000-0000-0000-0000-000000000001';
const jwt = (role) => `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.signature`;
const make = (extra = {}) => new Transport({
  url: 'https://project.supabase.co', publicKey: 'sb_publishable_example', userId,
  token: () => 'user-token', fetch: async () => ({ ok: true, status: 204 }), ...extra
});

test('solo acepta endpoints oficiales y claves públicas, sin redirecciones', async () => {
  for (const url of ['http://project.supabase.co', 'https://project.supabase.co.evil.test', 'https://project.supabase.co:444', 'https://user@project.supabase.co']) {
    assert.throws(() => make({ url }), { code: 'invalid' });
  }
  for (const publicKey of ['sb_secret_example', jwt('service_role')]) assert.throws(() => make({ publicKey }), { code: 'invalid' });
  assert.doesNotThrow(() => make({ publicKey: jwt('anon') }));
  let called = 0;
  const client = make({ fetch: async (url, opts) => {
    called++;
    assert.equal(url, 'https://project.supabase.co/rest/v1/rpc/bolsillo_invite');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.headers.Authorization, 'Bearer user-token');
    return { ok: true, status: 204 };
  } });
  await assert.rejects(client.request('@evil.test'), { code: 'invalid' });
  assert.equal(await client.invite(bookId, 'user@example.test', 'reader'), null);
  assert.equal(called, 1);
});

test('mapea conflictos y accesos revocados sin exponer errores del servidor', async () => {
  const conflict = make({ fetch: async () => ({ ok: false, status: 500, json: async () => ({ code: '40001', message: 'datos sensibles' }) }) });
  await assert.rejects(conflict.save(bookId, 1, { amount: 100 }), { code: 'conflict' });
  const denied = make({ fetch: async () => ({ ok: true, status: 200, json: async () => [] }) });
  await assert.rejects(denied.load(bookId), { code: 'forbidden' });
});

test('una sesión caducada o una configuración rechazada no implica revocación', async () => {
  for (const [status, code] of [[401, 'auth'], [403, 'remote']]) {
    const client = make({ fetch: async () => ({ ok: false, status }) });
    await assert.rejects(client.load(bookId), { code });
  }
});
