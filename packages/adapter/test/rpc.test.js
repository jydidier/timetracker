import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createCalendarApi, createRpc } from '../src/client/index.js';
import { serve } from '../src/node/index.js';
import { ServiceError } from '../src/node/errors.js';

/* Both ends of the bridge, with the serialisation done by the real one. */
const connect = (service, options) => {
    const toNode = new EventEmitter();
    const toPage = new EventEmitter();
    const emit = (target) => (event, payload) =>
        setImmediate(() => target.emit(event, JSON.parse(JSON.stringify(payload))));
    serve({ on: (...args) => toNode.on(...args), post: emit(toPage) }, service);
    return createRpc({
        ready: async () => {},
        send: async (...args) => emit(toNode)(...args),
        on: (...args) => toPage.on(...args)
    }, options);
};

test('changes reach the service, then listeners are told', async () => {
    const received = [];
    const { items } = createCalendarApi(connect({ moveItem: async (...args) => { received.push(args); } }));
    let updated = 0;
    items.onUpdated.addListener(() => updated++);
    await items.move('from', 'id', 'to');
    assert.deepEqual(received, [['from', 'id', 'to']]);
    assert.equal(updated, 1);
});

test('the identifier of a created item is given back', async () => {
    const { items } = createCalendarApi(connect({ createItem: async () => ({ id: 'new' }) }));
    assert.deepEqual(await items.create('calendar', {}), { id: 'new' });
});

test('error codes cross the bridge', async () => {
    const call = connect({ getItem: async () => { throw new ServiceError('conflict', 'changed'); } });
    await assert.rejects(call('getItem', 'c', 'i'), { code: 'conflict', message: 'changed' });
    await assert.rejects(call('constructor'), { code: 'internal' });
});

test('accounts in error are reported besides the tasks of the others', async () => {
    const errors = [];
    const { items } = createCalendarApi(connect({
        queryItems: async () => ({ values: [{ id: 'a' }], errors: [{ account: 'Work', code: 'auth' }] })
    }), { onQueried: found => errors.push(...found) });
    assert.deepEqual(await items.query({}), [{ id: 'a' }]);
    assert.equal(errors[0].account, 'Work');
});

test('a request without answer fails', async () => {
    const call = connect({ getItem: () => new Promise(() => {}) }, { timeout: 20 });
    await assert.rejects(call('getItem'), { code: 'network' });
});
