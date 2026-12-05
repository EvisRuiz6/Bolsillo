/* Transporte preparado para Supabase; todavía no está conectado a la interfaz. */
(function (root) {
  'use strict';
  const validId = (id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const failure = (code, message) => Object.assign(new Error(message), { code });
  function isPublicKey(key) {
    if (typeof key !== 'string') return false;
    if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
    const parts = key.split('.');
    if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return false;
    try {
      const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '='))).role === 'anon';
    } catch (e) { return false; }
  }

  class SupabaseTransport {
    static validateConnection(url, publicKey) {
      let endpoint;
      try { endpoint = new URL(url); } catch (e) { throw failure('invalid', 'URL de Supabase inválida.'); }
      if (endpoint.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/i.test(endpoint.hostname) ||
          endpoint.port || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash)
        throw failure('invalid', 'Usa la URL HTTPS de un proyecto Supabase.');
      if (!isPublicKey(publicKey)) throw failure('invalid', 'Usa una clave pública de Supabase.');
      return endpoint.origin;
    }

    constructor({ url, publicKey, userId, token, fetch: fetchFn }) {
      this.url = SupabaseTransport.validateConnection(url, publicKey);
      if (!validId(userId) || typeof token !== 'function' || typeof fetchFn !== 'function')
        throw failure('invalid', 'Faltan datos de conexión.');
      this.publicKey = publicKey;
      this.userId = userId;
      this.token = token;
      this.fetch = fetchFn;
    }

    async request(path, method = 'GET', body) {
      if (typeof path !== 'string' || !path.startsWith('/rest/v1/') || path.includes('\\') || path.includes('#'))
        throw failure('invalid', 'Ruta de Supabase inválida.');
      const accessToken = await this.token();
      if (typeof accessToken !== 'string' || !accessToken) throw failure('auth', 'Inicia sesión para continuar.');
      let response;
      try {
        response = await this.fetch(this.url + path, {
          method, redirect: 'error', referrerPolicy: 'no-referrer',
          headers: { apikey: this.publicKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) })
        });
      } catch (e) { throw failure('network', 'No se pudo conectar con Supabase.'); }
      if (response.ok && response.status === 204) return null;
      if (response.status === 401) throw failure('auth', 'La sesión ha caducado o no es válida.');
      if (response.status === 403) throw failure('remote', 'Supabase rechazó la operación.');
      let result;
      try { result = await response.json(); } catch (e) { throw failure('invalid', 'Respuesta inválida de Supabase.'); }
      if (!response.ok) {
        if (result && result.code === '40001') throw failure('conflict', 'El libro cambió en otro dispositivo.');
        throw failure('remote', 'Supabase rechazó la operación.');
      }
      return result;
    }

    async load(bookId) {
      if (!validId(bookId)) throw failure('invalid', 'Libro inválido.');
      const books = await this.request(`/rest/v1/bolsillo_shared_books?id=eq.${bookId}&select=id,document,version`);
      const role = await this.membership(bookId);
      if (!Array.isArray(books) || books.length > 1) throw failure('invalid', 'Respuesta de libro inválida.');
      if (!role) throw failure('forbidden', 'No tienes acceso a este libro.');
      if (!books.length) throw failure('remote', 'No se pudo leer el libro; intenta actualizar.');
      return { id: books[0].id, document: books[0].document, version: Number(books[0].version), role };
    }

    async membership(bookId) {
      if (!validId(bookId)) throw failure('invalid', 'Libro inválido.');
      const memberships = await this.request(`/rest/v1/bolsillo_shared_members?book_id=eq.${bookId}&user_id=eq.${this.userId}&select=role`);
      if (!Array.isArray(memberships) || memberships.length > 1 ||
          (memberships.length && (!memberships[0] || !['owner', 'editor', 'reader'].includes(memberships[0].role))))
        throw failure('invalid', 'Respuesta de permisos inválida.');
      return memberships.length ? memberships[0].role : null;
    }

    async listBooks() {
      const books = await this.request('/rest/v1/bolsillo_shared_books?select=id,name:document-%3E%3Ename,emoji:document-%3E%3Eemoji,version,updated_at&order=updated_at.desc');
      if (!Array.isArray(books) || !books.every((b) => b && validId(b.id) &&
          (b.name === null || typeof b.name === 'string') && (b.emoji === null || typeof b.emoji === 'string')))
        throw failure('invalid', 'Lista de libros inválida.');
      return books;
    }

    async listInvitations() {
      const invitations = await this.request('/rest/v1/rpc/bolsillo_my_invitations', 'POST', {});
      if (!Array.isArray(invitations) || !invitations.every((i) => i && validId(i.id) && validId(i.book_id) &&
          ['reader', 'editor'].includes(i.role) && typeof i.owner_email === 'string' &&
          (i.book_name === null || typeof i.book_name === 'string')))
        throw failure('invalid', 'Lista de invitaciones inválida.');
      return invitations;
    }

    async memberDirectory(bookId) {
      if (!validId(bookId)) throw failure('invalid', 'Libro inválido.');
      const members = await this.request('/rest/v1/rpc/bolsillo_member_directory', 'POST', { p_book: bookId });
      if (!Array.isArray(members) || !members.every((m) => m && validId(m.user_id) && typeof m.email === 'string' &&
          ['owner', 'editor', 'reader'].includes(m.role) && typeof m.pending === 'boolean'))
        throw failure('invalid', 'Lista de miembros inválida.');
      return members;
    }

    async listEvents() {
      const events = await this.request(`/rest/v1/bolsillo_shared_events?recipient_id=eq.${this.userId}&acknowledged=eq.false&select=id,book_id,kind,created_at&order=created_at.asc`);
      if (!Array.isArray(events)) throw failure('invalid', 'Lista de avisos inválida.');
      return events;
    }

    async acknowledge(eventId) {
      if (!validId(eventId)) throw failure('invalid', 'Aviso inválido.');
      return this.request('/rest/v1/rpc/bolsillo_ack_event', 'POST', { p_event: eventId });
    }

    async save(bookId, version, document) {
      if (!validId(bookId) || !Number.isSafeInteger(version) || version < 1) throw failure('invalid', 'Versión inválida.');
      return Number(await this.request('/rest/v1/rpc/bolsillo_save_book', 'POST',
        { p_book: bookId, p_version: version, p_document: document }));
    }

    async create(document) { return this.request('/rest/v1/rpc/bolsillo_create_book', 'POST', { p_document: document }); }
    async invite(bookId, email, role) {
      if (!validId(bookId) || typeof email !== 'string' || !email.trim() || !['reader', 'editor'].includes(role))
        throw failure('invalid', 'Invitación inválida.');
      return this.request('/rest/v1/rpc/bolsillo_invite', 'POST', { p_book: bookId, p_email: email.trim(), p_role: role });
    }
    async accept(invitationId) {
      if (!validId(invitationId)) throw failure('invalid', 'Invitación inválida.');
      return this.request('/rest/v1/rpc/bolsillo_accept_invitation', 'POST', { p_invitation: invitationId });
    }
    async setRole(bookId, userId, role) {
      if (!validId(bookId) || !validId(userId) || !['reader', 'editor'].includes(role)) throw failure('invalid', 'Rol inválido.');
      return this.request('/rest/v1/rpc/bolsillo_set_member', 'POST', { p_book: bookId, p_user: userId, p_role: role });
    }
    async revoke(bookId, userId) {
      if (!validId(bookId) || !validId(userId)) throw failure('invalid', 'Miembro inválido.');
      return this.request('/rest/v1/rpc/bolsillo_revoke', 'POST', { p_book: bookId, p_user: userId });
    }
  }
  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.SupabaseTransport = SupabaseTransport;
  if (typeof module !== 'undefined' && module.exports) module.exports = SupabaseTransport;
})(typeof window !== 'undefined' ? window : globalThis);
