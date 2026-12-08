const assert = require('node:assert/strict');
const { once, EventEmitter } = require('node:events');
const { setImmediate } = require('node:timers/promises');
const { mock, test } = require('node:test');
const { pathToFileURL } = require('node:url');

const receiveModule = pathToFileURL(require.resolve('baileys/lib/Socket/messages-recv.js'));
mock.module(new URL('./messages-send.js', receiveModule), {
  exports: { makeMessagesSocket: ({ socket }) => socket },
});

const receiveSocket = import(receiveModule.href).then(({ makeMessagesRecvSocket }) => makeMessagesRecvSocket);

async function connect(sendNode) {
  const ws = new EventEmitter();
  ws.isOpen = true;
  const ev = Object.assign(new EventEmitter(), { buffer: mock.fn(), flush: mock.fn() });
  const onUnexpectedError = mock.fn();
  const makeMessagesRecvSocket = await receiveSocket;
  makeMessagesRecvSocket({
    logger: { debug() {} },
    socket: { ws, ev, sendNode, onUnexpectedError },
  });
  assert.equal(ws.listenerCount('CB:status'), 1);
  return { ws, ev, onUnexpectedError };
}

test('acknowledges a live Status and preserves the routing attributes', async () => {
  const sent = new EventEmitter();
  const { ws, ev, onUnexpectedError } = await connect(async (ack) => sent.emit('ack', ack));
  const receipt = once(sent, 'ack');
  ws.emit('CB:status', {
    tag: 'status',
    attrs: { id: 'live', from: 'status@broadcast', participant: '101@lid', recipient: '102@lid', type: 'media' },
  });

  assert.deepEqual((await receipt)[0], {
    tag: 'ack',
    attrs: { id: 'live', to: 'status@broadcast', class: 'status', participant: '101@lid', recipient: '102@lid', type: 'media' },
  });
  await setImmediate();
  assert.equal(ev.buffer.mock.callCount(), 1);
  assert.equal(ev.flush.mock.callCount(), 1);
  assert.equal(onUnexpectedError.mock.callCount(), 0);
});

test('processes offline Status events in order and drains the queue after a failed ack', async () => {
  const sent = new EventEmitter();
  const attempts = [];
  const failure = new Error('socket send failed');
  const { ws, ev, onUnexpectedError } = await connect(async ({ attrs }) => {
    attempts.push(attrs.id);
    if (attrs.id === 'first') throw failure;
    sent.emit('ack', attrs);
  });
  const receipt = once(sent, 'ack');
  for (const id of ['first', 'second']) {
    ws.emit('CB:status', { tag: 'status', attrs: { id, from: 'status@broadcast', offline: 'true' } });
  }

  assert.deepEqual((await receipt)[0], { id: 'second', to: 'status@broadcast', class: 'status' });
  assert.deepEqual(attempts, ['first', 'second']);
  assert.equal(ev.buffer.mock.callCount(), 0);
  assert.equal(onUnexpectedError.mock.callCount(), 1);
  assert.deepEqual(onUnexpectedError.mock.calls[0].arguments, [failure, 'acking status stanza']);
});
