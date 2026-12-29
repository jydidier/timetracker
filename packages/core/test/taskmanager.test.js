/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Todo } from '@timetracker/core/jcal.js';
import { TaskManager } from '@timetracker/core/taskmanager.js';

const HOUR = 3600_000;
const START = Date.parse('2027-01-31T23:30:00Z');

const vtodo = (properties) => ['vtodo',
    Object.entries(properties).map(([name, value]) => [name, {}, 'text', value]), []];
const slice = (uid, parent, dtstart, due, status = 'COMPLETED') =>
    ({ uid, status, dtstart, due, 'related-to': parent, 'x-timetracker-type': 'SLICE' });
const subtask = (uid, parent, others) => ({ uid, summary: uid, 'related-to': parent, ...others });

/* Calendar kept in memory. fail(method, uid) makes an operation fail. */
const load = async (...tasks) => {
    const stored = new Map(tasks.map(task => [task.uid, vtodo(task)]));
    // onStore(properties) gives those the server keeps
    const state = { onStore: properties => properties, fail: () => false, now: START, stored };
    const copy = (uid) => new Todo(structuredClone(stored.get(uid)));
    const check = (method, uid) => { if (state.fail(method, uid)) throw new Error(`${method} ${uid}`); };
    let created = 0;
    const manager = new TaskManager({
        getTasks: async () => Array.from(stored.keys(), copy),
        getTask: async (uid) => stored.has(uid) ? copy(uid) : null,
        createTask: async ({ data }) => {
            check('create');
            const uid = `new-${++created}`;
            stored.set(uid, structuredClone([data[0], state.onStore([...data[1], ['uid', {}, 'text', uid]]), []]));
            return uid;
        },
        updateTask: async ({ uid, data }) => { check('update', uid); stored.set(uid, structuredClone([data[0], state.onStore(data[1]), data[2]])); },
        deleteTask: async (uid) => { check('delete', uid); stored.delete(uid); }
    }, { now: () => state.now });
    await manager.refresh();
    state.manager = manager;
    state.read = (uid, name) => stored.get(uid)[1].find(property => property[0] === name)?.[3];
    return state;
};
const uids = (tasks) => tasks.map(({ uid }) => uid);
const A = { uid: 'a', summary: 'A' };
const B = { uid: 'b', summary: 'B' };

test('the time of a task is the one of its slices and of its subtasks', async () => {
    const { manager } = await load(A, subtask('sub', 'a'),
        slice('s1', 'a', '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z'),
        slice('s2', 'sub', '2026-12-01T12:00:00Z', '2026-12-01T14:00:00Z'));
    assert.deepEqual(uids(manager.roots), ['a']);
    assert.equal(manager.getElapsedTime('a'), 3 * HOUR);
    assert.equal(manager.getElapsedTime('sub'), 2 * HOUR);
});

test('starting and stopping a task stores a slice, across two months', async () => {
    const state = await load(A);
    await state.manager.start('a');
    assert.equal(state.read('new-1', 'status'), 'IN-PROCESS');
    assert.equal(state.read('new-1', 'dtstart'), '2027-01-31T23:30:00Z');
    state.now += HOUR;
    assert.equal(state.manager.getElapsedTime('a'), HOUR);
    await state.manager.stop('a');
    assert.equal(state.read('new-1', 'due'), '2027-02-01T00:30:00Z');
    state.now += HOUR;
    assert.equal(state.manager.getElapsedTime('a'), HOUR);
    assert.equal(state.manager.isRunning('a'), false);
});

const without = (properties, ...names) => properties.filter(([name]) => !names.includes(name));
for (const [server, onStore] of [
    ['drops DTSTART without DUE, as Zimbra', properties =>
        properties.some(([name]) => name === 'due') ? properties : without(properties, 'dtstart', 'created')],
    ['always drops DTSTART', properties => without(properties, 'dtstart', 'created')]
]) {
    test(`the time is kept by a server which ${server}`, async () => {
        const state = await load(A);
        state.onStore = onStore;
        await state.manager.start('a');
        await state.manager.refresh();
        state.now += HOUR;
        assert.equal(state.manager.getRunningTime('a'), HOUR);
        await state.manager.saveProgress();
        await state.manager.refresh();
        assert.equal(state.manager.getRunningTime('a'), HOUR);
        await state.manager.stop('a');
        await state.manager.refresh();
        assert.equal(state.manager.getElapsedTime('a'), HOUR);
    });
}

test('the time since the start leaves out the former slices and the subtasks', async () => {
    const state = await load(A, subtask('sub', 'a'),
        slice('s1', 'a', '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z'),
        slice('s2', 'sub', '2026-12-01T12:00:00Z', '2026-12-01T14:00:00Z'));
    assert.equal(state.manager.getRunningTime('a'), null);
    await state.manager.start('a');
    state.now += HOUR / 2;
    assert.equal(state.manager.getRunningTime('a'), HOUR / 2);
    assert.equal(state.manager.getRunningTime('sub'), null);
    assert.equal(state.manager.getElapsedTime('a'), 3.5 * HOUR);
    await state.manager.stop('a');
    assert.equal(state.manager.getRunningTime('a'), null);
    assert.equal(state.manager.getElapsedTime('a'), 3.5 * HOUR);
});

test('a running task still runs after a restart', async () => {
    const state = await load(A, slice('s1', 'a', '2027-01-31T22:30:00Z', '2027-01-31T22:31:00Z', 'IN-PROCESS'));
    assert.equal(state.manager.isRunning('a'), true);
    assert.equal(state.manager.getElapsedTime('a'), HOUR);
    await state.manager.stop('a');
    assert.equal(state.read('s1', 'due'), '2027-01-31T23:30:00Z');
});

test('starting a task stops the others, unless several may run', async () => {
    const state = await load(A, B);
    await state.manager.start('a');
    await state.manager.start('b');
    assert.deepEqual([state.manager.isRunning('a'), state.manager.isRunning('b')], [false, true]);
    state.manager.isParallel = true;
    await state.manager.start('a');
    assert.deepEqual([state.manager.isRunning('a'), state.manager.isRunning('b')], [true, true]);
});

test('a double click starts a single slice', async () => {
    const { manager, stored } = await load(A);
    await Promise.all([manager.start('a'), manager.start('a')]);
    assert.equal(stored.size, 2);
});

test('a slice stopped elsewhere keeps its end', async () => {
    const state = await load(A, slice('s1', 'a', '2027-01-31T22:00:00Z', '2027-01-31T22:00:01Z', 'IN-PROCESS'));
    state.stored.set('s1', vtodo(slice('s1', 'a', '2027-01-31T22:00:00Z', '2027-01-31T22:30:00Z')));
    await state.manager.stop('a');
    assert.equal(state.read('s1', 'due'), '2027-01-31T22:30:00Z');
    assert.equal(state.manager.getElapsedTime('a'), HOUR / 2);
});

test('nothing is shown as done when the calendar refuses it', async () => {
    const state = await load(A);
    state.fail = method => method === 'create';
    await assert.rejects(state.manager.start('a'));
    assert.equal(state.manager.isRunning('a'), false);
    state.fail = () => false;
    await state.manager.start('a');
    state.fail = method => method === 'update';
    await assert.rejects(state.manager.stop('a'));
    assert.equal(state.manager.isRunning('a'), true);
});

test('completed subtasks and subtasks without status remain subtasks', async () => {
    const { manager } = await load(A,
        subtask('done', 'a', { status: 'COMPLETED', due: '2026-12-31T10:00:00Z' }), subtask('bare', 'a'));
    assert.deepEqual(uids(manager.getTask('a').children), ['bare', 'done']);
    assert.equal(manager.getElapsedTime('a'), 0);
});

test('tasks without a known parent, or which are each other\'s parent, are shown', async () => {
    const { manager } = await load(subtask('lost', 'elsewhere'),
        subtask('x', 'y'), subtask('y', 'x'), subtask('z', 'y'), subtask('self', 'self'));
    const all = (tasks) => tasks.flatMap(task => [task.uid, ...all(task.children)]);
    assert.deepEqual(all(manager.roots).sort(), ['lost', 'self', 'x', 'y', 'z']);
    assert.equal(manager.getElapsedTime('x'), 0);
});

test('editing only writes the changed fields, and keeps the time and the subtasks', async () => {
    const { manager, read } = await load({ ...A, status: 'COMPLETED', description: 'Old', priority: 3 },
        subtask('sub', 'a'), slice('s1', 'a', '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z'));
    const before = { title: 'A', description: 'Old' };
    assert.equal(await manager.edit('a', before, { ...before, title: 'New' }), 'saved');
    assert.deepEqual(['summary', 'status', 'description', 'priority'].map(name => read('a', name)),
        ['New', 'COMPLETED', 'Old', 3]);
    assert.equal(manager.getElapsedTime('a'), HOUR);
    assert.equal(manager.getTask('a').children.length, 1);
});

test('a change made elsewhere is not overwritten without asking', async () => {
    const { manager, stored, read } = await load(A);
    const before = { title: 'A', description: '' };
    stored.set('a', vtodo({ uid: 'a', summary: 'Theirs', description: 'Theirs' }));
    assert.equal(await manager.edit('a', before, { ...before, title: 'Mine' }), 'refused');
    assert.equal(read('a', 'summary'), 'Theirs');
    assert.equal(await manager.edit('a', before, { ...before, title: 'Mine' }, () => true), 'saved');
    assert.deepEqual([read('a', 'summary'), read('a', 'description')], ['Mine', 'Theirs']);
    stored.delete('a');
    assert.equal(await manager.edit('a', before, { ...before, title: 'Mine' }), 'missing');
});

test('deleting a task deletes its subtasks and their slices, and can be resumed', async () => {
    const state = await load(A, B, subtask('sub', 'a'), subtask('deep', 'sub'),
        slice('s1', 'a', '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z'),
        slice('s2', 'deep', '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z'));
    assert.equal(state.manager.countSubtasks('a'), 2);
    state.fail = (method, uid) => uid === 'sub';
    await assert.rejects(state.manager.remove('a'));
    assert.deepEqual(Array.from(state.stored.keys()), ['a', 'b', 'sub', 's1']);
    state.fail = () => false;
    await state.manager.remove('a');
    assert.deepEqual(Array.from(state.stored.keys()), ['b']);
    assert.deepEqual(uids(state.manager.roots), ['b']);
});

test('the slices of the former versions are shown repaired, then converted', async () => {
    const local = (uid, dtstart, due, status) => ({ uid, summary: 'A', status, dtstart, due, 'related-to': 'a', 'x-icanban-parent': 'a' });
    const state = await load({ ...A, summary: 'Renamed' },
        local('s1', '2026-11-20T10:00:01', '2026-11-20T11:00:01', 'COMPLETED'),
        local('s2', '2026-11-21T10:00:01', '2026-11-21T10:00:01', 'IN-PROCESS'));
    assert.deepEqual([state.manager.countLegacy(), state.manager.getElapsedTime('a')], [2, HOUR]);
    assert.equal(state.manager.isRunning('a'), false);
    await state.manager.convertLegacy();
    assert.equal(state.manager.countLegacy(), 0);
    // the forgotten one had no duration, which iCalendar does not allow: it lasts a second
    assert.equal(state.manager.getElapsedTime('a'), HOUR + 1000);
    assert.equal(state.read('s1', 'dtstart'), new Date(2026, 11, 20, 10, 0, 1).toISOString().replace('.000', ''));
});

test('the progress of the running slices is saved', async () => {
    const state = await load(A);
    await state.manager.start('a');
    state.now += HOUR;
    await state.manager.saveProgress();
    assert.equal(state.read('new-1', 'due'), '2027-02-01T00:30:00Z');
    assert.equal(state.manager.isRunning('a'), true);
});
