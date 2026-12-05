/* Orquesta libros compartidos sin incluirlos en el almacenamiento de libros locales. */
(function (root) {
  'use strict';
  const modules = typeof module !== 'undefined' && module.exports ? {
    SharedAuth: require('./shared-auth.js'), SupabaseTransport: require('./supabase-transport.js'),
    SharedRealtime: require('./shared-realtime.js'), SharedBook: require('./shared-sync.js')
  } : root.Bolsillo;
  const failure = (code, message) => Object.assign(new Error(message), { code });
  const validId = (id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

  class SharedWorkspace {
    constructor({ url, publicKey, fetch: fetchFn, storage, online, WebSocket: Socket, validate, onChange, allowReload = () => true,
      setTimeout: setTimer = setTimeout, clearTimeout: clearTimer = clearTimeout }) {
      this.url = modules.SupabaseTransport.validateConnection(url, publicKey);
      if (!storage || typeof fetchFn !== 'function' || typeof online !== 'function' ||
          typeof validate !== 'function' || typeof onChange !== 'function' || typeof allowReload !== 'function' || typeof Socket !== 'function')
        throw failure('invalid', 'No se pudo preparar la compartición.');
      Object.assign(this, { publicKey, fetch: fetchFn, storage, online, Socket, validate, onChange, allowReload, setTimer, clearTimer });
      this.accountKey = `bolsillo.shared.account.v1.${this.url}`;
      const saved = storage.getItem(this.accountKey);
      this.userId = validId(saved) ? saved : null;
      this.auth = new modules.SharedAuth({ url: this.url, publicKey, fetch: fetchFn });
      this.transport = null;
      this.realtime = null;
      this.book = null;
      this.ready = false;
      this.connected = false;
      this.timer = null;
      this.syncing = null;
      this.resync = false;
      this.generation = 0;
      this.openGeneration = 0;
      this.retryMs = 2000;
    }

    cachePrefix(userId = this.userId) { return `bolsillo.shared.v2.${this.url}.${userId}.`; }
    cachedIds(includeDrafts = false) {
      if (!this.userId) return [];
      const prefix = this.cachePrefix();
      const ids = new Set();
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        const suffix = key && key.startsWith(prefix) ? key.slice(prefix.length) : '';
        const id = includeDrafts && suffix.endsWith('.draft') ? suffix.slice(0, -6) : suffix;
        if (validId(id)) ids.add(id);
      }
      return [...ids];
    }

    clearAccount(userId) {
      if (!validId(userId)) return;
      const prefix = this.cachePrefix(userId), keys = [];
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        if (key && key.startsWith(prefix)) keys.push(key);
      }
      keys.forEach((key) => this.storage.removeItem(key));
    }

    hasDraft(userId = this.userId) {
      if (!userId) return false;
      const prefix = this.cachePrefix(userId);
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        if (key && key.startsWith(prefix) && key.endsWith('.draft')) return true;
      }
      return false;
    }

    clearRevoked(bookId) {
      if (this.book && this.book.bookId === bookId) {
        const revoked = this.book;
        this.book = null;
        revoked.revoke();
      }
      this.storage.removeItem(`${this.cachePrefix()}${bookId}`);
      this.storage.removeItem(`${this.cachePrefix()}${bookId}.draft`);
    }

    async probe() {
      if (!this.online()) throw failure('offline', 'Necesitas conexión para comprobar el servicio.');
      let response;
      try {
        response = await this.fetch(`${this.url}/rest/v1/bolsillo_shared_books?select=id&limit=0`, {
          method: 'HEAD', redirect: 'error', referrerPolicy: 'no-referrer', headers: { apikey: this.publicKey }
        });
      } catch (e) { throw failure('network', 'No se pudo comprobar el servicio.'); }
      if (response.status === 404) throw failure('setup', 'La API de libros compartidos no está disponible. Revisa la migración y su exposición.');
      if (!response.ok && response.status !== 401 && response.status !== 403)
        throw failure('remote', 'No se pudo comprobar la API de libros compartidos.');
    }

    async signIn(email, password) {
      if (!this.online()) throw failure('offline', 'Se necesita conexión para iniciar sesión.');
      if (this.book && this.book.pending) throw failure('busy', 'Hay un guardado en curso.');
      await this.probe();
      this.stopRealtime();
      this.closeBook();
      const previous = this.userId;
      let userId;
      try {
        if (this.auth.userId()) await this.auth.signOut();
        userId = await this.auth.signIn(email, password);
        if (previous && previous !== userId) {
          if (this.hasDraft(previous)) throw failure('draft', 'La cuenta anterior tiene borradores pendientes; consérvalos antes de cambiar de cuenta.');
          this.clearAccount(previous);
        }
        this.storage.setItem(this.accountKey, userId);
      } catch (e) {
        this.transport = null;
        if (this.auth.userId()) {
          try { await this.auth.signOut(); } catch (logoutError) {
            throw failure('auth', 'No se pudo cambiar de cuenta ni cerrar la sesión remota.');
          }
        }
        throw e;
      }
      this.userId = userId;
      this.transport = new modules.SupabaseTransport({ url: this.url, publicKey: this.publicKey, userId,
        token: () => this.auth.token(), fetch: this.fetch });
      this.startRealtime();
      this.onChange();
      return userId;
    }

    stopRealtime() {
      ++this.generation;
      if (this.timer !== null) this.clearTimer(this.timer);
      this.timer = null;
      const socket = this.realtime;
      this.realtime = null;
      this.ready = false;
      this.connected = false;
      if (this.book) this.book.changed();
      if (socket) socket.disconnect();
    }

    startRealtime() {
      this.stopRealtime();
      if (!this.transport || !this.auth.userId()) return;
      const generation = this.generation;
      const realtime = new modules.SharedRealtime({
        url: this.url, publicKey: this.publicKey, userId: this.userId, token: () => this.auth.token(),
        WebSocket: this.Socket,
        onState: (state) => {
          if (generation !== this.generation) return;
          if (state === 'ready') {
            this.connected = true;
            this.retryMs = 2000;
            this.synchronize(generation);
          } else if (state === 'disconnected') {
            this.connected = false;
            this.ready = false;
            if (this.book) this.book.changed();
            this.onChange();
            this.retry(generation);
          }
        },
        onEvent: (event) => {
          if (generation !== this.generation) return;
          this.ready = false;
          if (this.book && event.bookId === this.book.bookId) this.book.changed();
          this.onChange();
          this.synchronize(generation);
        }
      });
      this.realtime = realtime;
      if (!this.online()) return this.retry(generation);
      realtime.connect().catch((e) => {
        if (generation !== this.generation) return;
        this.ready = false;
        this.lastError = e.message || 'No se pudo conectar en tiempo real.';
        this.onChange();
        this.retry(generation);
      });
    }

    retry(generation) {
      if (generation !== this.generation || this.timer !== null) return;
      const delay = this.retryMs;
      this.retryMs = Math.min(60000, delay * 2);
      this.timer = this.setTimer(() => {
        this.timer = null;
        if (generation === this.generation) this.startRealtime();
      }, delay);
    }

    async synchronize(generation = this.generation) {
      if (generation !== this.generation || !this.connected || !this.online()) return;
      if (this.syncing === generation) { this.resync = true; return; }
      this.syncing = generation;
      this.ready = false;
      try {
        do {
          this.resync = false;
          for (const id of this.cachedIds(true)) {
            const role = await this.transport.membership(id);
            if (generation !== this.generation || !this.connected) return;
            if (!role) this.clearRevoked(id);
          }
          const events = await this.transport.listEvents();
          if (generation !== this.generation || !this.connected) return;
          for (const event of events) {
            if (!validId(event.id) || !validId(event.book_id) ||
                !['invited', 'accepted', 'role_changed', 'revoked', 'changed'].includes(event.kind))
              throw failure('invalid', 'Aviso compartido inválido.');
            if (event.kind === 'revoked') {
              this.clearRevoked(event.book_id);
            } else if (this.book && this.book.bookId === event.book_id) this.book.changed();
            await this.transport.acknowledge(event.id);
            if (generation !== this.generation || !this.connected) return;
          }
          if (this.book && !this.book.pending && !this.book.pendingDraft() && this.allowReload()) {
            const book = this.book;
            try { await book.reload(); }
            catch (e) {
              if (generation !== this.generation) return;
              if ((e.code === 'forbidden' || e.code === 'revoked') && this.book === book) this.book = null;
              else throw e;
            }
          }
          if (generation !== this.generation || !this.connected) return;
        } while (this.resync);
        this.lastError = null;
        this.ready = true;
      } catch (e) {
        if (generation !== this.generation) return;
        this.ready = false;
        this.lastError = e.message;
        if (this.realtime) this.realtime.disconnect();
      } finally {
        if (this.syncing === generation) {
          this.syncing = null;
          this.onChange();
        }
      }
    }

    async listBooks() {
      if (this.ready) return this.transport.listBooks();
      return this.cachedIds().map((id) => {
        let cached;
        try { cached = JSON.parse(this.storage.getItem(`${this.cachePrefix()}${id}`)); }
        catch (e) { throw failure('invalid', 'Una copia compartida local no es válida.'); }
        if (!cached || !this.validate(cached.document)) throw failure('invalid', 'Una copia compartida local no es válida.');
        return { id, name: cached.document.name, emoji: cached.document.emoji || '📒' };
      });
    }

    async open(bookId) {
      if (!this.userId || !validId(bookId)) throw failure('invalid', 'Libro compartido inválido.');
      if (this.book && this.book.pending) throw failure('busy', 'Hay un guardado en curso.');
      const generation = this.generation, userId = this.userId, opening = ++this.openGeneration;
      const transport = this.transport || { url: this.url };
      const book = new modules.SharedBook({ userId: this.userId, bookId, transport, storage: this.storage,
        online: () => this.connected && this.online() && !!this.transport, validate: this.validate,
        active: () => this.userId === userId && (this.book === book || this.openGeneration === opening) });
      if (!this.ready && this.connected) throw failure('busy', 'Se están comprobando los permisos.');
      await book.open();
      if (generation !== this.generation || userId !== this.userId || opening !== this.openGeneration)
        throw failure('auth', 'La cuenta o el libro activo cambió durante la carga.');
      this.book = book;
      this.onChange();
      return book.snapshot();
    }

    canEdit() { return !!this.book && this.ready && this.online() && this.book.canEdit(); }
    closeBook() { ++this.openGeneration; this.book = null; }
    async save(document) {
      if (!this.canEdit()) throw failure('readonly', 'El libro compartido está en solo lectura o pendiente de sincronización.');
      try { return await this.book.save(document); } finally { this.onChange(); }
    }
    requireOwner() {
      if (!this.canEdit() || this.book.snapshot().role !== 'owner')
        throw failure('readonly', 'Solo el propietario conectado puede administrar los permisos.');
    }
    async create(document) {
      if (!this.ready || !this.online()) throw failure('offline', 'Se necesita conexión para compartir.');
      if (!this.validate(document)) throw failure('invalid', 'El libro no es válido.');
      return this.transport.create(document);
    }
    async signOut(discardDraft = false) {
      if (this.book && this.book.pending) throw failure('busy', 'Hay un guardado en curso.');
      if (this.hasDraft() && !discardDraft)
        throw failure('draft', 'Guarda el borrador antes de cerrar sesión.');
      const id = this.userId;
      this.stopRealtime();
      this.closeBook();
      this.transport = null;
      this.userId = null;
      let cleanupError = null;
      try {
        this.clearAccount(id);
        this.storage.removeItem(this.accountKey);
      } catch (e) { cleanupError = e; }
      try { await this.auth.signOut(); }
      catch (e) {
        if (cleanupError) throw failure('storage', 'No se pudieron borrar todas las copias ni cerrar la sesión remota.');
        throw e;
      } finally { this.onChange(); }
      if (cleanupError) throw failure('storage', 'No se pudieron borrar todas las copias compartidas de este dispositivo.');
    }
  }
  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.SharedWorkspace = SharedWorkspace;
  if (typeof module !== 'undefined' && module.exports) module.exports = SharedWorkspace;
})(typeof window !== 'undefined' ? window : globalThis);
