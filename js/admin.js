/* El portal no carga libros ni copia datos de la PWA. */
(function () {
  'use strict';
  const url = 'https://bveopckwqaviheazaefw.supabase.co';
  const publicKey = 'sb_publishable_XOiZR4MztIjMvCCU1FxuFg_8VaRDNx5';
  const { SharedAuth, SupabaseTransport } = window.Bolsillo;
  const auth = new SharedAuth({ url, publicKey, fetch: window.fetch.bind(window) });
  const $ = (id) => document.getElementById(id);
  let transport = null, generation = 0, accessRevision = 0, usersRevision = 0, offset = 0, permitted = false;

  function error(message) {
    $('error').textContent = message;
    $('error').hidden = !message;
  }
  function clearUsers() {
    $('users').replaceChildren();
    $('users-status').textContent = '';
    $('previous').hidden = true;
    $('next').hidden = true;
  }
  function clearPrivileges() {
    ++accessRevision;
    ++usersRevision;
    permitted = false;
    $('admin-section').hidden = true;
    $('load-users').disabled = false;
    clearUsers();
  }
  function current(id, userId) { return id === generation && auth.userId() === userId; }

  async function checkAccess() {
    const id = generation, userId = auth.userId(), button = $('check-access');
    clearPrivileges();
    if (!userId || !transport) return;
    const revision = accessRevision;
    error('');
    button.disabled = true;
    $('access-status').textContent = 'Comprobando permisos en el servidor…';
    try {
      const allowed = await transport.request('/rest/v1/rpc/bolsillo_is_administrator', 'POST', {});
      if (!current(id, userId) || revision !== accessRevision) return;
      if (typeof allowed !== 'boolean') throw new Error('Respuesta de permisos inválida.');
      permitted = allowed;
      $('admin-section').hidden = !allowed;
      $('access-status').textContent = allowed ? 'Acceso administrativo confirmado por el servidor.' :
        'Esta cuenta no tiene acceso administrativo. Los libros se gestionan en la aplicación Bolsillo.';
    } catch (e) {
      if (!current(id, userId) || revision !== accessRevision) return;
      $('access-status').textContent = 'No se pudo verificar el acceso administrativo. La configuración requiere revisión.';
      error(e.message || 'No se pudieron comprobar los permisos.');
    } finally {
      if (current(id, userId) && revision === accessRevision) button.disabled = false;
    }
  }

  async function loadUsers(pageOffset) {
    if (!permitted || !auth.userId() || !transport) return;
    const id = generation, userId = auth.userId(), revision = ++usersRevision;
    clearUsers();
    error('');
    $('load-users').disabled = true;
    $('users-status').textContent = 'Consultando cuentas…';
    try {
      const users = await transport.request('/rest/v1/rpc/bolsillo_administrator_users', 'POST', { p_offset: pageOffset });
      if (!current(id, userId) || revision !== usersRevision || !permitted) return;
      if (!Array.isArray(users) || users.length > 100 || !users.every((u) => u && typeof u.user_id === 'string' &&
          (u.email === null || typeof u.email === 'string') && typeof u.confirmed === 'boolean' &&
          typeof u.created_at === 'string')) throw new Error('Respuesta de cuentas inválida.');
      offset = pageOffset;
      $('users-status').textContent = users.length ? `${users.length} cuentas en esta página.` : 'No hay cuentas en esta página.';
      for (const user of users) {
        const row = document.createElement('div'), label = document.createElement('strong'), detail = document.createElement('small');
        row.className = 'user';
        label.textContent = user.email || 'Sin correo';
        detail.textContent = `${user.confirmed ? 'Correo confirmado' : 'Correo sin confirmar'} · ${user.user_id}`;
        row.append(label, detail);
        $('users').append(row);
      }
      $('previous').hidden = offset === 0;
      $('next').hidden = users.length < 100;
    } catch (e) {
      if (!current(id, userId) || revision !== usersRevision || !permitted) return;
      clearPrivileges();
      $('access-status').textContent = 'No se pudieron consultar las cuentas. Comprueba de nuevo los permisos.';
      error(e.message || 'No se pudieron consultar las cuentas.');
    } finally {
      if (current(id, userId) && revision === usersRevision) $('load-users').disabled = false;
    }
  }

  $('login').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button'), id = ++generation;
    button.disabled = true;
    error('');
    try {
      const userId = await auth.signIn(form.elements.email.value, form.elements.password.value);
      if (!current(id, userId)) return;
      transport = new SupabaseTransport({ url, publicKey, userId, token: () => auth.token(), fetch: window.fetch.bind(window) });
      $('login-section').hidden = true;
      $('session-section').hidden = false;
      await checkAccess();
    } catch (e) {
      if (id === generation) error(e.message || 'No se pudo iniciar sesión.');
    } finally {
      form.elements.password.value = '';
      button.disabled = false;
    }
  });
  $('logout').addEventListener('click', async () => {
    ++generation;
    clearPrivileges();
    $('check-access').disabled = false;
    transport = null;
    $('session-section').hidden = true;
    $('login-section').hidden = false;
    $('login').reset();
    error('');
    try { await auth.signOut(); } catch (e) { error('Sesión local cerrada; no se pudo cerrar la sesión remota.'); }
  });
  $('check-access').addEventListener('click', checkAccess);
  $('load-users').addEventListener('click', () => loadUsers(0));
  $('previous').addEventListener('click', () => loadUsers(Math.max(0, offset - 100)));
  $('next').addEventListener('click', () => loadUsers(offset + 100));
})();
