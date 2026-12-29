/*
 * Runs against a real CalDAV server holding at least two empty task calendars:
 *   CALDAV_URL=http://localhost:5232/ CALDAV_USER=test CALDAV_PASSWORD=test npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Component, Todo } from '@timetracker/core/jcal.js';
import { CalendarService } from '../src/node/index.js';

const { CALDAV_URL, CALDAV_USER, CALDAV_PASSWORD } = process.env;
const account = (changes) => ({
    id: 'one', name: 'One', serverUrl: CALDAV_URL, username: CALDAV_USER,
    auth: { type: 'basic', password: CALDAV_PASSWORD }, ...changes
});
const asTodo = ({ item }) => new Component(item).first('vtodo');

test('CalDAV server', { skip: !CALDAV_URL && 'CALDAV_URL is not set' }, async (t) => {
    const service = new CalendarService();
    service.setAccounts([account()]);
    const [first, second] = (await service.queryCalendars()).values;
    const query = async (options) => (await service.queryItems(options)).values;
    let id;

    await t.test('create', async () => {
        const todo = new Todo();
        todo.summary = 'Été';
        todo.status = 'NEEDS-ACTION';
        todo.due = new Date('2026-12-31T10:00:00Z').toISOString();
        const created = await service.createItem(first.id, { item: todo.data });
        const items = await query({ calendarId: first.id });
        assert.equal(items.length, 1);
        id = items[0].id;
        assert.equal(created.id, id);
        assert.equal(asTodo(items[0]).summary, 'Été');
        assert.equal(asTodo(items[0]).due, '2026-12-31T10:00:00Z');
    });

    await t.test('update', async () => {
        const todo = asTodo(await service.getItem(first.id, id));
        todo.status = 'COMPLETED';
        await service.updateItem(first.id, id, { item: todo.data });
        assert.equal(asTodo(await service.getItem(first.id, id)).status, 'COMPLETED');
    });

    await t.test('a change made elsewhere is not overwritten', async () => {
        const other = new CalendarService();
        other.setAccounts([account()]);
        const todo = asTodo(await service.getItem(first.id, id));
        await other.updateItem(first.id, id, { item: asTodo(await other.getItem(first.id, id)).data });
        await assert.rejects(service.updateItem(first.id, id, { item: todo.data }), { code: 'conflict' });
    });

    await t.test('move keeps the identifier', async () => {
        await service.moveItem(first.id, id, second.id);
        assert.deepEqual((await query()).map(item => [item.calendarId, item.id]), [[second.id, id]]);
    });

    await t.test('two accounts, one of them in error', async () => {
        const both = new CalendarService();
        both.setAccounts([
            account(),
            account({ id: 'two', name: 'Two', auth: { type: 'basic', password: 'wrong' } }),
            account({ id: 'three', name: 'Three', serverUrl: 'http://localhost:1/' }),
            account({ id: 'four', name: 'Four', auth: { type: 'oauth' } })
        ]);
        const { values, errors } = await both.queryItems();
        assert.equal(values.length, 1);
        assert.deepEqual(errors.map(({ account, code }) => [account, code]),
            [['Two', 'auth'], ['Three', 'network'], ['Four', 'unsupported']]);
    });

    await t.test('remove', async () => {
        await service.removeItem(second.id, id);
        assert.deepEqual(await query(), []);
    });
});
