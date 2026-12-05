/* Autenticación aislada: las credenciales de sesión viven solo en memoria. */
(function (root) {
  'use strict';
  const Transport = typeof module !== 'undefined' && module.exports
    ? require('./supabase-transport.js') : root.Bolsillo.SupabaseTransport;
  const failure = (code, message) => Object.assign(new Error(message), { code });
  const validId = (id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

  class SharedAuth {
    constructor({ url, publicKey, fetch: fetchFn, now = Date.now }) {
      this.url = Transport.validateConnection(url, publicKey);
      if (typeof fetchFn !== 'function' || typeof now !== 'function') throw failure('invalid', 'Conexión inválida.');
      this.publicKey = publicKey;
      this.fetch = fetchFn;
      this.now = now;
      this.session = null;
      this.generation = 0;
      this.refreshing = null;
    }

    async request(path, body, accessToken) {
      let response;
      try {
        response = await this.fetch(this.url + path, {
          method: 'POST', redirect: 'error', referrerPolicy: 'no-referrer',
          headers: { apikey: this.publicKey, 'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
          body: JSON.stringify(body)
        });
      } catch (e) { throw failure('network', 'No se pudo conectar con Supabase.'); }
      if (!response.ok) throw failure('auth', 'No se pudo autenticar la cuenta.');
      if (response.status === 204) return null;
      try { return await response.json(); } catch (e) { throw failure('invalid', 'Respuesta de autenticación inválida.'); }
    }

    readSession(data, expectedId) {
      if (!data || !validId(data.user && data.user.id) ||
          typeof data.access_token !== 'string' || !data.access_token ||
          typeof data.refresh_token !== 'string' || !data.refresh_token ||
          !Number.isFinite(data.expires_in) || data.expires_in <= 0 ||
          (expectedId && data.user.id !== expectedId))
        throw failure('invalid', 'La sesión recibida no es válida.');
      return { userId: data.user.id, access: data.access_token, refresh: data.refresh_token,
        expiresAt: this.now() + data.expires_in * 1000 };
    }

    userId() { return this.session ? this.session.userId : null; }

    async signUp(email, password) {
      if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password)
        throw failure('invalid', 'Introduce correo y contraseña.');
      const result = await this.request('/auth/v1/signup', { email: email.trim(), password });
      const id = result && ((result.user && result.user.id) || result.id);
      if (!validId(id)) throw failure('invalid', 'Respuesta de registro inválida.');
    }

    async signIn(email, password) {
      if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password)
        throw failure('invalid', 'Introduce correo y contraseña.');
      const generation = ++this.generation;
      this.session = null;
      this.refreshing = null;
      const result = await this.request('/auth/v1/token?grant_type=password', { email: email.trim(), password });
      const session = this.readSession(result);
      if (generation !== this.generation) throw failure('auth', 'La sesión cambió durante el inicio.');
      this.session = session;
      return session.userId;
    }

    async token() {
      const current = this.session;
      if (!current) throw failure('auth', 'Inicia sesión para continuar.');
      if (current.expiresAt > this.now() + 60000) return current.access;
      if (!this.refreshing) {
        const generation = this.generation;
        const promise = (async () => {
          const result = await this.request('/auth/v1/token?grant_type=refresh_token', { refresh_token: current.refresh });
          const session = this.readSession(result, current.userId);
          if (generation !== this.generation || this.session !== current)
            throw failure('auth', 'La sesión cambió durante la renovación.');
          this.session = session;
          return session.access;
        })();
        this.refreshing = promise;
        const clear = () => { if (this.refreshing === promise) this.refreshing = null; };
        promise.then(clear, clear);
      }
      return this.refreshing;
    }

    async signOut() {
      const old = this.session;
      ++this.generation;
      this.session = null;
      this.refreshing = null;
      if (old) await this.request('/auth/v1/logout', {}, old.access);
    }
  }
  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.SharedAuth = SharedAuth;
  if (typeof module !== 'undefined' && module.exports) module.exports = SharedAuth;
})(typeof window !== 'undefined' ? window : globalThis);
