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

/* two ended slices of a day with a break, one of the day before; noon is the same day everywhere tests run */
const local = (day, hour) => new Date(2027, 0, day, hour).toISOString().replace('.000', '');
const recorded = () => [
    slice('s1', 'a', local(30, 9), local(30, 10)),
    slice('s2', 'a', local(30, 12), local(30, 13)),
    slice('s0', 'a', local(29, 9), local(29, 10))
];
const sliceUids = ({ stored }) => Array.from(stored.keys()).filter(uid => uid !== 'a');

test('stopping a task merges its slices of the same day, without counting the breaks', async () => {
    const state = await load(A, ...recorded());
    state.now = new Date(2027, 0, 30, 15).getTime();
    await state.manager.start('a');
    state.now += HOUR;
    await state.manager.stop('a');
    assert.deepEqual(sliceUids(state), ['s1', 's0']);
    assert.deepEqual([state.read('s1', 'dtstart'), state.read('s1', 'due')], [local(30, 9), local(30, 16)]);
    assert.equal(state.manager.getElapsedTime('a'), 4 * HOUR);
    await state.manager.refresh();
    assert.equal(state.manager.getElapsedTime('a'), 4 * HOUR);
    // and once more, into the merged one
    state.now += HOUR;
    await state.manager.start('a');
    state.now += HOUR;
    await state.manager.stop('a');
    assert.deepEqual(sliceUids(state), ['s1', 's0']);
    assert.equal(state.manager.getElapsedTime('a'), 5 * HOUR);
});

test('an interrupted merge neither loses nor counts time twice, and is finished later', async () => {
    const state = await load(A, B, ...recorded());
    state.now = new Date(2027, 0, 30, 15).getTime();
    await state.manager.start('a');
    state.now += HOUR;
    state.fail = (method) => method === 'delete';
    await assert.rejects(state.manager.start('b')); // which stops the first task
    assert.equal(state.manager.isRunning('b'), true);
    assert.equal(sliceUids(state).length, 6);
    await state.manager.refresh();
    assert.equal(state.manager.getElapsedTime('a'), 4 * HOUR);
    state.fail = () => false;
    await state.manager.start('a');
    await state.manager.stop('a');
    assert.equal(state.stored.has('s2'), false);
    assert.equal(state.stored.has('new-1'), false);
    assert.equal(state.manager.getElapsedTime('a'), 4 * HOUR + 1000);
});

test('a slice edited by someone is not merged, nor are the periods used once the dates are changed', async () => {
    const [s1, s2, s0] = recorded();
    const periods = [s1.dtstart, s1.due, s2.dtstart, s2.due].join('/');
    const state = await load(A, { ...s1, description: 'Notes' }, s2, s0,
        { ...slice('s3', 'a', local(28, 9), local(28, 12)), 'x-timetracker-periods': periods });
    assert.equal(state.manager.getElapsedTime('a'), 6 * HOUR);
    state.now = new Date(2027, 0, 31, 15).getTime();
    await state.manager.start('a');
    await state.manager.stop('a');
    assert.deepEqual(sliceUids(state), ['s1', 's2', 's0', 's3', 'new-1']);
});

test('the time is given by day, week, month and year, with its tasks', async () => {
    const { manager } = await load(A, subtask('sub', 'a'), ...recorded(),
        slice('s4', 'sub', local(31, 23), local(32, 2)));
    const read = (unit) => manager.getPeriods(unit).map(({ start, total, tasks }) =>
        [new Date(start).getDate(), total / HOUR, tasks.map(({ path, duration }) => [path.join('>'), duration / HOUR])]);
    assert.deepEqual(read('day'), [
        [1, 2, [['A>sub', 2]]], [31, 1, [['A>sub', 1]]], [30, 2, [['A', 2]]], [29, 1, [['A', 1]]]
    ]);
    assert.deepEqual(read('month'), [[1, 2, [['A>sub', 2]]], [1, 4, [['A', 3], ['A>sub', 1]]]]);
    assert.deepEqual(read('year'), [[1, 6, [['A', 3], ['A>sub', 3]]]]);
    assert.equal(manager.getTimeBetween(new Date(2027, 0, 30).getTime(), new Date(2027, 1, 1).getTime()), 3 * HOUR);
    // for a task only, or with its subtasks
    const from = new Date(2027, 0, 31).getTime();
    assert.equal(manager.getTimeBetween(from, Infinity, { uid: 'a' }), 3 * HOUR);
    assert.equal(manager.getTimeBetween(from, Infinity, { uid: 'sub' }), 3 * HOUR);
    assert.equal(manager.getTimeBetween(-Infinity, from, { uid: 'sub' }), 0);
    assert.deepEqual(manager.getPeriods('year', { uid: 'sub' }).map(({ total }) => total / HOUR), [3]);
    assert.equal(manager.getPeriods('year', { uid: 'a' })[0].total, 6 * HOUR);
});

const hour = (day, time) => new Date(2027, 0, day, time).getTime();
const hours = (manager) => manager.getTimes('a').map(({ start, end }) => [start, end].map(time => new Date(time).getHours()));

test('a period of a merged slice can be corrected, added and deleted', async () => {
    const [s1, s2] = recorded();
    const state = await load(A, s1, s2);
    const { manager } = state;
    state.now = hour(30, 20);
    assert.equal(await manager.changeTime('a', null, { start: hour(30, 15), end: hour(30, 16) }), 'saved');
    assert.equal(sliceUids(state).length, 1);
    assert.deepEqual(hours(manager), [[15, 16], [12, 13], [9, 10]]);
    const [, middle] = manager.getTimes('a');
    assert.equal(manager.isOverlapping('a', middle, { start: hour(30, 11), end: hour(30, 14) }), false);
    assert.equal(manager.isOverlapping('a', middle, { start: hour(30, 9), end: hour(30, 14) }), true);
    assert.equal(await manager.changeTime('a', middle, { start: hour(30, 11), end: hour(30, 14) }), 'saved');
    assert.deepEqual(hours(manager), [[15, 16], [11, 14], [9, 10]]);
    // it is no longer the one which was shown
    assert.equal(await manager.changeTime('a', middle, null), 'missing');
    assert.equal(manager.getElapsedTime('a'), 5 * HOUR);
    for (const time of manager.getTimes('a')) await manager.changeTime('a', time, null);
    assert.deepEqual([sliceUids(state), manager.getElapsedTime('a')], [[], 0]);
});

test('a running task can have started earlier, or have ended', async () => {
    const state = await load(A);
    const { manager } = state;
    state.now = hour(30, 12);
    await manager.start('a');
    await manager.changeTime('a', manager.getTimes('a')[0], { start: hour(30, 10), end: null });
    assert.deepEqual([manager.isRunning('a'), manager.getRunningTime('a')], [true, 2 * HOUR]);
    state.now = hour(30, 20);
    await manager.changeTime('a', manager.getTimes('a')[0], { start: hour(30, 10), end: hour(30, 13) });
    assert.deepEqual([manager.isRunning('a'), manager.getElapsedTime('a')], [false, 3 * HOUR]);
});

test('a slice which lost its start can be repaired, and a period stored twice is deleted once', async () => {
    const [s1, s2] = recorded();
    const lost = { ...s1, uid: 'lost' };
    delete lost.dtstart;
    const merged = { ...slice('s3', 'a', s1.dtstart, s2.due), 'x-timetracker-periods': [s1.dtstart, s1.due, s2.dtstart, s2.due].join('/') };
    const state = await load(A, merged, s2, { ...lost, due: local(29, 10) });
    const { manager } = state;
    state.now = hour(30, 20);
    assert.equal(manager.getTimes('a').length, 3);
    await manager.changeTime('a', manager.getTimes('a')[0], null);
    assert.deepEqual([state.stored.has('s2'), manager.getElapsedTime('a')], [false, HOUR]);
    const broken = manager.getTimes('a').at(-1);
    assert.equal(broken.start, NaN);
    await manager.changeTime('a', broken, { start: hour(29, 8), end: broken.end });
    assert.equal(manager.getElapsedTime('a'), 3 * HOUR);
    assert.equal(state.read('lost', 'dtstart'), local(29, 8));
});
