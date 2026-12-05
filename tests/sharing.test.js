const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('RLS y RPC aíslan libros, roles, invitaciones, revocaciones y conflictos', async () => {
  const db = new PGlite();
  const users = {
    owner: '10000000-0000-0000-0000-000000000001',
    reader: '10000000-0000-0000-0000-000000000002',
    editor: '10000000-0000-0000-0000-000000000003',
    outsider: '10000000-0000-0000-0000-000000000004'
  };
  const as = async (id) => {
    await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id}'`);
  };
  const query = (sql, args = []) => db.query(sql, args);
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
    `);
    for (const [name, id] of Object.entries(users)) {
      await query('insert into auth.users values ($1, $2, now())', [id, `${name}@example.test`]);
    }
    await db.exec(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '202612040001_shared_books.sql'), 'utf8'));

    await as(users.owner);
    const book = (await query(`select public.bolsillo_create_book('{"name":"Privado"}') as id`)).rows[0].id;
    await assert.rejects(query('select public.bolsillo_invite($1,$2,$3)', [book, 'reader@example.test', 'owner']));
    await query('select public.bolsillo_invite($1, $2, $3)', [book, 'reader@example.test', 'reader']);
    await query('select public.bolsillo_invite($1, $2, $3)', [book, 'editor@example.test', 'editor']);
    const directory = (await query('select email, role, pending from public.bolsillo_member_directory($1)', [book])).rows;
    assert.ok(directory.some((item) => item.email === 'reader@example.test' && item.role === 'reader' && item.pending));
    const invitations = (await query('select id,user_id from public.bolsillo_shared_invitations')).rows;
    const invitationFor = (id) => invitations.find((item) => item.user_id === id).id;

    await as(users.outsider);
    assert.equal((await query('select * from public.bolsillo_shared_books')).rows.length, 0);
    assert.equal((await query('select * from public.bolsillo_shared_invitations')).rows.length, 0);
    assert.equal((await query('select * from public.bolsillo_my_invitations()')).rows.length, 0);
    assert.equal((await query('select * from public.bolsillo_shared_events')).rows.length, 0);
    await assert.rejects(query('select public.bolsillo_accept_invitation($1)', [invitationFor(users.reader)]));
    await assert.rejects(query('select * from public.bolsillo_member_directory($1)', [book]));
    await assert.rejects(query('select public.bolsillo_invite($1,$2,$3)', [book, 'outsider@example.test', 'editor']));
    const outsiderBook = (await query(`select public.bolsillo_create_book('{"name":"Otro"}') as id`)).rows[0].id;

    await as(users.reader);
    assert.equal((await query('select * from public.bolsillo_shared_books')).rows.length, 0);
    const visibleInvites = (await query('select * from public.bolsillo_my_invitations()')).rows;
    assert.equal(visibleInvites.length, 1);
    assert.equal(visibleInvites[0].owner_email, 'owner@example.test');
    assert.equal(visibleInvites[0].book_name, 'Privado');
    assert.deepEqual((await query('select kind from public.bolsillo_shared_events')).rows.map((event) => event.kind), ['invited']);
    await query('select public.bolsillo_accept_invitation($1)', [invitationFor(users.reader)]);
    assert.equal((await query('select * from public.bolsillo_shared_books')).rows.length, 1);
    await assert.rejects(query(`select public.bolsillo_save_book($1, 1, '{"name":"no"}')`, [book]));
    await assert.rejects(query(`update public.bolsillo_shared_books set document='{"name":"no"}' where id=$1`, [book]));
    await assert.rejects(query('select public.bolsillo_set_member($1,$2,$3)', [book, users.reader, 'editor']));

    await as(users.editor);
    await query('select public.bolsillo_accept_invitation($1)', [invitationFor(users.editor)]);
    await assert.rejects(query('select * from public.bolsillo_member_directory($1)', [book]));
    assert.equal((await query(`select public.bolsillo_save_book($1, 1, '{"name":"Actualizado"}') as version`, [book])).rows[0].version, 2);
    await assert.rejects(query(`select public.bolsillo_save_book($1, 1, '{"name":"Obsoleto"}')`, [book]), /Conflicto de versión/);
    await assert.rejects(query('select public.bolsillo_set_member($1,$2,$3)', [book, users.editor, 'owner']));
    await assert.rejects(query('delete from public.bolsillo_shared_members where book_id=$1', [book]));

    await as(users.owner);
    assert.equal((await query('select document from public.bolsillo_shared_books where id=$1', [book])).rows[0].document.name, 'Actualizado');
    assert.equal((await query('select * from public.bolsillo_shared_books where id=$1', [outsiderBook])).rows.length, 0);
    await query('select public.bolsillo_set_member($1,$2,$3)', [book, users.editor, 'reader']);
    await as(users.editor);
    await assert.rejects(query(`select public.bolsillo_save_book($1, 2, '{"name":"no"}')`, [book]));
    await as(users.owner);
    await query('select public.bolsillo_revoke($1,$2)', [book, users.reader]);
    await as(users.reader);
    assert.equal((await query('select * from public.bolsillo_shared_books')).rows.length, 0);
    assert.ok((await query('select kind from public.bolsillo_shared_events')).rows.some((event) => event.kind === 'revoked'));
    await assert.rejects(query(`select public.bolsillo_save_book($1, 2, '{"name":"no"}')`, [book]));
  } finally { await db.close(); }
});
