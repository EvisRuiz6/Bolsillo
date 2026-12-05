const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('solo el UUID designado puede listar cuentas y no puede alterar administradores', async () => {
  const db = new PGlite();
  const admin = '10000000-0000-0000-0000-000000000001';
  const other = '10000000-0000-0000-0000-000000000002';
  const query = (sql, args = []) => db.query(sql, args);
  const as = async (id) => db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id}'`);
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, created_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
    `);
    await query('insert into auth.users values ($1,$2,now(),now()),($3,$4,now(),now())',
      [admin, 'admin@example.test', other, 'other@example.test']);
    await db.exec(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '202612040002_administration.sql'), 'utf8'));
    await as(admin);
    assert.equal((await query('select public.bolsillo_is_administrator() as allowed')).rows[0].allowed, false);
    await assert.rejects(query('select * from public.bolsillo_administrator_users(0)'));
    await db.exec('reset role');
    await query('insert into public.bolsillo_administrator(user_id) values ($1)', [admin]);
    await assert.rejects(query('insert into public.bolsillo_administrator(user_id) values ($1)', [other]));
    await as(other);
    assert.equal((await query('select public.bolsillo_is_administrator() as allowed')).rows[0].allowed, false);
    await assert.rejects(query('select * from public.bolsillo_administrator_users(0)'));
    await assert.rejects(query('select * from public.bolsillo_administrator'));
    await assert.rejects(query('update public.bolsillo_administrator set user_id=$1', [other]));
    await as(admin);
    assert.equal((await query('select public.bolsillo_is_administrator() as allowed')).rows[0].allowed, true);
    assert.equal((await query('select * from public.bolsillo_administrator_users(0)')).rows.length, 2);
    await assert.rejects(query('select public.bolsillo_administrator_users(-1)'));
    await assert.rejects(query('update public.bolsillo_administrator set user_id=$1', [other]));
    await db.exec('reset role; set role anon');
    await assert.rejects(query('select public.bolsillo_is_administrator()'));
    await assert.rejects(query('select * from public.bolsillo_administrator_users(0)'));
  } finally { await db.close(); }
});
