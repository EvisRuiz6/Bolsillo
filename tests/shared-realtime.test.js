const test = require('node:test');
const assert = require('node:assert/strict');
const SharedRealtime = require('../js/shared-realtime.js');

const userId = '10000000-0000-0000-0000-000000000001';
const bookId = '20000000-0000-0000-0000-000000000001';
const eventId = '30000000-0000-0000-0000-000000000001';
class Socket {
  constructor(url) { this.url = url; this.sent = []; Socket.latest = this; }
  send(text) { this.sent.push(JSON.parse(text)); }
  close() { this.closed = true; }
  emit(message) { this.onmessage({ data: JSON.stringify(message) }); }
}
const setup = (token = async () => 'user-token') => {
  const states = [], events = [];
  let tick;
  const client = new SharedRealtime({
    url: 'https://project.supabase.co', publicKey: 'sb_publishable_example', userId, token,
    WebSocket: Socket, onState: (s) => states.push(s), onEvent: (e) => events.push(e),
    setInterval: (f) => { tick = f; return 1; }, clearInterval: () => {}
  });
  return { client, states, events, tick: () => tick() };
};
const reply = (socket, topic) => socket.emit({ topic, event: 'phx_reply', ref: '1',
  payload: { status: 'ok', response: { postgres_changes: [{ id: 12, schema: 'public', table: 'bolsillo_shared_events', event: 'INSERT' }] } } });

test('escucha únicamente avisos de su usuario y cierra si la suscripción no coincide', async () => {
  const { client, states, events } = setup();
  await client.connect();
  const socket = Socket.latest;
  assert.ok(socket.url.startsWith('wss://project.supabase.co/'));
  socket.onopen();
  const join = socket.sent[0];
  assert.equal(join.payload.access_token, 'user-token');
  assert.equal(join.payload.config.postgres_changes[0].filter, `recipient_id=eq.${userId}`);
  reply(socket, client.topic);
  socket.emit({ topic: client.topic, event: 'system', payload: { status: 'ok', extension: 'postgres_changes' } });
  assert.deepEqual(states, ['connecting', 'ready']);
  const change = { topic: client.topic, event: 'postgres_changes', payload: { ids: [12], data: {
    schema: 'public', table: 'bolsillo_shared_events', type: 'INSERT',
    record: { id: eventId, book_id: bookId, recipient_id: userId, kind: 'changed' }
  } } };
  socket.emit(change);
  assert.deepEqual(events, [{ id: eventId, bookId, kind: 'changed' }]);
  change.payload.ids = [999];
  socket.emit(change);
  assert.equal(socket.closed, true);
  assert.equal(states.at(-1), 'disconnected');
  assert.equal(events.length, 1);
});

test('cierra la conexión si falta confirmación del heartbeat', async () => {
  const { client, states, tick } = setup();
  await client.connect();
  const socket = Socket.latest;
  socket.onopen();
  await tick();
  assert.equal(socket.sent.at(-1).event, 'heartbeat');
  await tick();
  assert.equal(socket.closed, true);
  assert.equal(states.at(-1), 'disconnected');
});

test('suspende la suscripción cuando el servidor informa fallo de Postgres', async () => {
  const { client, states } = setup();
  await client.connect();
  const socket = Socket.latest;
  socket.onopen();
  reply(socket, client.topic);
  socket.emit({ topic: client.topic, event: 'system', payload: { status: 'error', extension: 'postgres_changes' } });
  assert.equal(socket.closed, true);
  assert.equal(states.at(-1), 'disconnected');
});

test('un fallo de token de una conexión anterior no cierra otra nueva', async () => {
  let tokenCalls = 0, rejectOld;
  const { client, tick } = setup(() => {
    tokenCalls++;
    if (tokenCalls === 2) return new Promise((resolve, reject) => { rejectOld = reject; });
    return Promise.resolve('user-token');
  });
  await client.connect();
  Socket.latest.onopen();
  const pending = tick();
  await client.connect();
  const current = Socket.latest;
  rejectOld(new Error('old'));
  await pending;
  assert.notEqual(current.closed, true);
  client.disconnect();
});
