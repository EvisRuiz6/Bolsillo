/* Suscripción aislada; la interfaz debe recargar y verificar permisos al conectarse. */
(function (root) {
  'use strict';
  const Transport = typeof module !== 'undefined' && module.exports
    ? require('./supabase-transport.js') : root.Bolsillo.SupabaseTransport;
  const validId = (id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const failure = (code, message) => Object.assign(new Error(message), { code });

  class SharedRealtime {
    constructor({ url, publicKey, userId, token, WebSocket: Socket, onState, onEvent,
      setInterval: setTimer = setInterval, clearInterval: clearTimer = clearInterval }) {
      this.url = Transport.validateConnection(url, publicKey);
      if (!validId(userId) || typeof token !== 'function' || typeof Socket !== 'function' ||
          typeof onState !== 'function' || typeof onEvent !== 'function')
        throw failure('invalid', 'No se pudo preparar la conexión en tiempo real.');
      Object.assign(this, { publicKey, userId, token, Socket, onState, onEvent, setTimer, clearTimer });
      this.topic = `realtime:bolsillo-${userId}`;
      this.socket = null;
      this.timer = null;
      this.generation = 0;
      this.ref = 1;
      this.subscriptionId = null;
      this.joined = false;
      this.subscribed = false;
      this.heartbeatRef = null;
      this.heartbeatPending = false;
      this.lastToken = null;
    }

    async connect() {
      this.disconnect();
      const generation = this.generation;
      this.onState('connecting');
      let access;
      try { access = await this.token(); } catch (e) {
        if (generation === this.generation) this.onState('disconnected');
        throw e;
      }
      if (generation !== this.generation) return;
      if (typeof access !== 'string' || !access) {
        this.onState('disconnected');
        throw failure('auth', 'Inicia sesión para continuar.');
      }
      this.lastToken = access;
      let socket;
      try {
        socket = new this.Socket(`${this.url.replace(/^https:/, 'wss:')}/realtime/v1/websocket?apikey=${encodeURIComponent(this.publicKey)}&vsn=1.0.0`);
      } catch (e) {
        this.onState('disconnected');
        throw failure('network', 'No se pudo abrir la conexión en tiempo real.');
      }
      this.socket = socket;
      socket.onopen = () => {
        if (this.socket !== socket) return;
        try {
          this.send(this.topic, 'phx_join', {
            config: { broadcast: { ack: false, self: false }, presence: { enabled: false },
              postgres_changes: [{ event: 'INSERT', schema: 'public', table: 'bolsillo_shared_events',
                filter: `recipient_id=eq.${this.userId}` }], private: false },
            access_token: access
          }, '1', '1');
          this.timer = this.setTimer(() => this.heartbeat(socket), 20000);
        } catch (e) { if (this.socket === socket) this.disconnect(); }
      };
      socket.onmessage = (event) => {
        if (this.socket === socket) this.message(event.data);
      };
      socket.onerror = () => { if (this.socket === socket) this.disconnect(); };
      socket.onclose = () => { if (this.socket === socket) this.disconnect(); };
    }

    send(topic, event, payload, ref, joinRef) {
      this.socket.send(JSON.stringify({ topic, event, payload, ref, join_ref: joinRef || null }));
    }

    async heartbeat(socket) {
      if (this.socket !== socket) return;
      if (this.heartbeatRef !== null || this.heartbeatPending) return this.disconnect();
      this.heartbeatPending = true;
      try {
        const access = await this.token();
        if (this.socket !== socket) return;
        if (typeof access !== 'string' || !access) return this.disconnect();
        if (access !== this.lastToken) {
          this.lastToken = access;
          this.send(this.topic, 'access_token', { access_token: access }, String(++this.ref), '1');
        }
        this.heartbeatRef = String(++this.ref);
        this.send('phoenix', 'heartbeat', {}, this.heartbeatRef, null);
      } catch (e) { if (this.socket === socket) this.disconnect(); }
      finally { if (this.socket === socket) this.heartbeatPending = false; }
    }

    message(raw) {
      let msg;
      try { msg = JSON.parse(raw); } catch (e) { return this.disconnect(); }
      if (!msg || typeof msg !== 'object') return this.disconnect();
      if (msg.topic === 'phoenix' && msg.event === 'phx_reply' && msg.ref === this.heartbeatRef) {
        if (msg.payload && msg.payload.status === 'ok') this.heartbeatRef = null;
        else this.disconnect();
        return;
      }
      if (msg.topic !== this.topic) return;
      if (msg.event === 'phx_close' || msg.event === 'phx_error') return this.disconnect();
      if (msg.event === 'phx_reply' && msg.ref === '1') {
        const changes = msg.payload && msg.payload.response && msg.payload.response.postgres_changes;
        if (!msg.payload || msg.payload.status !== 'ok' || !Array.isArray(changes) || changes.length !== 1 || !changes[0] ||
            !Number.isSafeInteger(changes[0].id) || changes[0].schema !== 'public' ||
            changes[0].table !== 'bolsillo_shared_events' || changes[0].event !== 'INSERT')
          return this.disconnect();
        this.subscriptionId = changes[0].id;
        this.joined = true;
        return;
      }
      if (msg.event === 'phx_reply' && msg.payload && msg.payload.status !== 'ok') return this.disconnect();
      if (msg.event === 'system') {
        const p = msg.payload;
        if (!p || p.status !== 'ok') return this.disconnect();
        if (p.extension === 'postgres_changes') {
          if (!this.joined) return this.disconnect();
          this.subscribed = true;
          this.onState('ready');
        }
        return;
      }
      if (msg.event !== 'postgres_changes') return;
      const p = msg.payload, data = p && p.data, record = data && data.record;
      if (!this.joined || !p || !Array.isArray(p.ids) || !p.ids.includes(this.subscriptionId) ||
          !data || data.schema !== 'public' || data.table !== 'bolsillo_shared_events' ||
          data.type !== 'INSERT' || data.errors || !record || record.recipient_id !== this.userId ||
          !validId(record.id) || !validId(record.book_id) ||
          !['invited', 'accepted', 'role_changed', 'revoked', 'changed'].includes(record.kind))
        return this.disconnect();
      this.onEvent({ id: record.id, bookId: record.book_id, kind: record.kind });
    }

    disconnect() {
      const socket = this.socket;
      ++this.generation;
      this.socket = null;
      if (this.timer !== null) this.clearTimer(this.timer);
      this.timer = null;
      this.heartbeatRef = null;
      this.heartbeatPending = false;
      this.lastToken = null;
      this.subscriptionId = null;
      this.joined = false;
      this.subscribed = false;
      if (socket) {
        socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
        socket.close();
        this.onState('disconnected');
      }
    }
  }
  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.SharedRealtime = SharedRealtime;
  if (typeof module !== 'undefined' && module.exports) module.exports = SharedRealtime;
})(typeof window !== 'undefined' ? window : globalThis);
