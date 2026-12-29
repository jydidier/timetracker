/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * The tests marked "todo" reproduce the bugs listed in TODO.md: they fail without
 * failing the run. Remove the mark once the bug is fixed.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TaskManager } from '@timetracker/core/taskmanager.js';

const HOUR = 3600_000;
const vtodo = (properties) => ['vtodo',
    Object.entries(properties).map(([name, value]) => [name, {}, 'text', value]), []];
const slice = (uid, parent, dtstart, due, status = 'COMPLETED') =>
    ({ uid, status, dtstart, due, 'related-to': parent });

/* Calendar kept in memory; `stored` is what a restart would find. */
const load = async (...tasks) => {
    const stored = new Map(tasks.map(task => [task.uid, vtodo(task)]));
    const calendar = {
        getTasks: async () => Array.from(stored.values(), todo =>
            ({ format: 'jcal', item: ['vcalendar', [], [structuredClone(todo)]] })),
        createTask: async ({ data }) => {
            const uid = `new-${stored.size}`;
            stored.set(uid, structuredClone([data[0], [...data[1], ['uid', {}, 'text', uid]], []]));
            return uid;
        },
        updateTask: async ({ uid, data }) => { stored.set(uid, structuredClone(data)); },
        deleteTask: async (uid) => { stored.delete(uid); }
    };
    const manager = new TaskManager();
    manager.setCalendarManager(calendar);
    await manager.refreshAllTasks();
    const read = (uid, name) => stored.get(uid)[1].find(property => property[0] === name)?.[3];
    return { manager, stored, read };
};

/* The task manager writes everything to the console. */
console.log = () => {};

test('the time of a task is the one of its slices and of its subtasks', async () => {
    const { manager } = await load(
        { uid: 'task', summary: 'Task' },
        { uid: 'sub', summary: 'Subtask', status: 'NEEDS-ACTION', 'related-to': 'task' },
        slice('s1', 'task', '2026-12-01T10:00:00', '2026-12-01T11:00:00'),
        slice('s2', 'sub', '2026-12-01T12:00:00', '2026-12-01T14:00:00')
    );
    assert.deepEqual(Array.from(manager.getTaskMap().keys()), ['task']);
    assert.equal(manager.getElapsedTime('task'), 3 * HOUR);
    assert.equal(manager.getElapsedTime('sub'), 2 * HOUR);
});

test('starting and stopping a task stores a slice', async () => {
    const { manager, stored, read } = await load({ uid: 'task', summary: 'Task' });
    await manager.startTask('task');
    assert.equal(read('new-1', 'status'), 'IN-PROCESS');
    await manager.stopTask('task');
    assert.equal(stored.size, 2);
    assert.equal(read('new-1', 'status'), 'COMPLETED');
    assert.equal(read('new-1', 'related-to'), 'task');
});

test('a slice starts now', { todo: 'months are counted from 0' }, async () => {
    const { manager, read } = await load({ uid: 'task', summary: 'Task' });
    await manager.startTask('task');
    const start = new Date(read('new-1', 'dtstart'));
    assert.ok(Math.abs(Date.now() - start) < 5000, String(start));
});

test('a date does not depend on the time zone of the device', { todo: 'local time without zone' }, async () => {
    const { manager, read } = await load({ uid: 'task', summary: 'Task' });
    await manager.startTask('task');
    assert.match(read('new-1', 'dtstart'), /Z$/);
});

test('a running task still runs after a restart', { todo: 'the state is only in memory' }, async () => {
    const { manager, read } = await load({ uid: 'task', summary: 'Task' },
        slice('s1', 'task', '2026-12-01T10:00:00', '2026-12-01T10:00:00', 'IN-PROCESS'));
    assert.ok(manager.getElapsedTime('task') > 0);
    await manager.stopTask('task');
    assert.equal(read('s1', 'status'), 'COMPLETED');
});

test('a completed subtask remains a subtask', { todo: 'taken for a slice' }, async () => {
    const { manager } = await load({ uid: 'task', summary: 'Task' },
        { uid: 'sub', status: 'COMPLETED', summary: 'Done in iCanban', due: '2026-12-31T10:00:00', 'related-to': 'task' });
    assert.equal(manager.getElapsedTime('task'), 0);
    assert.equal(manager.getTask('task').children.size, 1);
});

test('a subtask without status is shown', { todo: 'taken for a slice' }, async () => {
    const { manager } = await load({ uid: 'task', summary: 'Task' },
        { uid: 'sub', summary: 'Subtask', 'related-to': 'task' });
    assert.equal(manager.getTask('task').children.size, 1);
});

test('a task whose parent is unknown is shown', { todo: 'never displayed' }, async () => {
    const { manager } = await load({ uid: 'sub', summary: 'Subtask', status: 'NEEDS-ACTION', 'related-to': 'elsewhere' });
    assert.equal(manager.getTaskMap().size, 1);
});

test('deleting a task deletes its subtasks', { todo: 'throws once the slices are deleted' }, async () => {
    const { manager, stored } = await load({ uid: 'task', summary: 'Task' },
        { uid: 'sub', summary: 'Subtask', status: 'NEEDS-ACTION', 'related-to': 'task' },
        slice('s1', 'task', '2026-12-01T10:00:00', '2026-12-01T11:00:00'));
    await manager.deleteTask('task');
    assert.equal(stored.size, 0);
});

test('starting a task stops the other one', { todo: 'both are counted' }, async () => {
    const { manager, read } = await load({ uid: 'a', summary: 'A' }, { uid: 'b', summary: 'B' });
    await manager.startTask('a');
    await manager.startTask('b');
    assert.equal(read('new-2', 'status'), 'COMPLETED');
});
