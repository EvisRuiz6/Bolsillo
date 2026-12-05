/* Núcleo de sincronización compartida; la aplicación todavía no lo conecta a su interfaz. */
(function (root) {
  'use strict';

  const copy = (value) => JSON.parse(JSON.stringify(value));
  const keyFor = (project, userId, bookId) => `bolsillo.shared.v2.${project}.${userId}.${bookId}`;
  const validId = (id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const roles = new Set(['owner', 'editor', 'reader']);
  const error = (code, message) => Object.assign(new Error(message), { code });

  class SharedBook {
    constructor({ userId, bookId, transport, storage, online, validate, active = () => true }) {
      if (!validId(userId) || !validId(bookId) || !transport || !storage || typeof online !== 'function' ||
          typeof validate !== 'function' || typeof active !== 'function')
        throw error('invalid', 'No se pudo iniciar el libro compartido.');
      Object.assign(this, { userId, bookId, transport, storage, online, validate, active });
      this.key = keyFor(transport.url || 'local', userId, bookId);
      this.draftKey = `${this.key}.draft`;
      this.current = null;
      this.draft = null;
      this.pending = false;
      this.stale = false;
      this.revoked = false;
      this.revision = 0;
    }

    validateSnapshot(snapshot) {
      if (!snapshot || snapshot.id !== this.bookId || !roles.has(snapshot.role) ||
          !Number.isSafeInteger(snapshot.version) || snapshot.version < 1 || !this.validate(snapshot.document))
        throw error('invalid', 'El libro recibido no es válido.');
      return copy(snapshot);
    }

    snapshot() { return this.current && copy(this.current); }
    pendingDraft() { return this.draft && copy(this.draft); }
    canEdit() {
      return !!this.current && !this.revoked && !this.pending && !this.stale && !this.draft &&
        this.online() && ['owner', 'editor'].includes(this.current.role);
    }

    async open() {
      if (this.revoked) throw error('revoked', 'El acceso a este libro fue revocado.');
      if (this.pending) throw error('busy', 'Hay una operación pendiente.');
      if (!this.draft) {
        const savedDraft = this.storage.getItem(this.draftKey);
        if (savedDraft) {
          let document;
          try { document = JSON.parse(savedDraft); } catch (e) { throw error('invalid', 'El borrador local no es válido.'); }
          if (!this.validate(document)) throw error('invalid', 'El borrador local no es válido.');
          this.draft = document;
        }
      }
      if (!this.online()) {
        const cached = this.storage.getItem(this.key);
        if (!cached) throw error('offline', 'No hay una copia local de este libro.');
        let parsed;
        try { parsed = JSON.parse(cached); } catch (e) { throw error('invalid', 'La copia local no es válida.'); }
        this.current = this.validateSnapshot(parsed);
        this.stale = true;
        return this.snapshot();
      }
      if (this.draft) {
        const cached = this.storage.getItem(this.key);
        if (!cached) throw error('draft', 'Hay un borrador pendiente. Consérvalo antes de recargar.');
        let parsed;
        try { parsed = JSON.parse(cached); } catch (e) { throw error('invalid', 'La copia local no es válida.'); }
        this.current = this.validateSnapshot(parsed);
        this.stale = true;
        return this.snapshot();
      }
      return this.reload();
    }

    async reload(discardDraft = false) {
      if (this.revoked) throw error('revoked', 'El acceso a este libro fue revocado.');
      if (this.pending) throw error('busy', 'Hay una operación pendiente.');
      if (this.draft && !discardDraft) throw error('draft', 'Conserva o descarta el borrador antes de recargar.');
      if (!this.online()) throw error('offline', 'Se necesita conexión para actualizar el libro.');
      this.pending = true;
      const revision = this.revision;
      try {
        const snapshot = this.validateSnapshot(await this.transport.load(this.bookId));
        if (this.revoked) throw error('revoked', 'El acceso a este libro fue revocado.');
        if (!this.active()) throw error('cancelled', 'La cuenta o el libro activo cambió.');
        this.storage.setItem(this.key, JSON.stringify(snapshot));
        if (this.draft) this.storage.removeItem(this.draftKey);
        this.current = snapshot;
        this.draft = null;
        this.stale = revision !== this.revision;
        return this.snapshot();
      } catch (e) {
        if (!this.active()) throw error('cancelled', 'La cuenta o el libro activo cambió.');
        if (e.code === 'forbidden' || e.code === 'revoked') this.revoke();
        throw e;
      } finally { this.pending = false; }
    }

    async save(document) {
      if (this.revoked) throw error('revoked', 'El acceso a este libro fue revocado.');
      if (this.pending) throw error('busy', 'Hay una operación pendiente.');
      if (!this.current || !roles.has(this.current.role) || this.current.role === 'reader')
        throw error('readonly', 'Este libro es de solo lectura.');
      if (!this.online()) throw error('offline', 'Los libros compartidos solo se editan con conexión.');
      if (this.stale || this.draft) throw error('stale', 'Recarga el libro antes de editarlo.');
      if (!this.validate(document)) throw error('invalid', 'Los datos del libro no son válidos.');
      const draft = copy(document);
      this.pending = true;
      const revision = this.revision;
      try {
        const version = await this.transport.save(this.bookId, this.current.version, draft);
        if (this.revoked) throw error('revoked', 'El acceso a este libro fue revocado.');
        if (!this.active()) throw error('cancelled', 'La cuenta o el libro activo cambió.');
        if (!Number.isSafeInteger(version) || version !== this.current.version + 1)
          throw error('uncertain', 'No se pudo confirmar la versión guardada.');
        const next = { ...this.current, document: draft, version };
        this.storage.setItem(this.key, JSON.stringify(next));
        this.current = next;
        this.stale = revision !== this.revision;
        return this.snapshot();
      } catch (e) {
        if (!this.active()) throw error('cancelled', 'La cuenta o el libro activo cambió.');
        if (e.code === 'forbidden' || e.code === 'revoked') {
          this.revoke();
        } else if (e.code !== 'cancelled') {
          this.draft = draft;
          this.stale = true;
          try { this.storage.setItem(this.draftKey, JSON.stringify(draft)); }
          catch (storageError) { e.draftNotPersisted = true; }
        }
        throw e;
      } finally { this.pending = false; }
    }

    changed() {
      if (!this.revoked) { this.revision++; this.stale = true; }
    }

    revoke() {
      this.current = null;
      this.draft = null;
      this.stale = true;
      this.revoked = true;
      this.revision++;
      this.storage.removeItem(this.key);
      this.storage.removeItem(this.draftKey);
    }
  }

  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.SharedBook = SharedBook;
  if (typeof module !== 'undefined' && module.exports) module.exports = SharedBook;
})(typeof window !== 'undefined' ? window : globalThis);
