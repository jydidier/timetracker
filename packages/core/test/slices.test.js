/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Todo } from '@timetracker/core/jcal.js';
import { convertLegacy, createSlice, getParent, readSlice, stopSlice } from '@timetracker/core/slices.js';

const vtodo = (properties) => new Todo(['vtodo',
    Object.entries(properties).map(([name, value]) => [name, {}, 'text', value]), []]);
const former = (dtstart, due, others) => vtodo({
    summary: 'Task', status: 'COMPLETED', dtstart, due, 'related-to': 't', 'x-icanban-parent': 't', ...others
});
const NOW = new Date(2027, 5, 15).getTime();
const read = (todo, now = NOW) => {
    const slice = readSlice(todo, { parentTitle: 'Task', now });
    return slice && [new Date(slice.start), new Date(slice.end)];
};

test('a slice is stored in UTC, marked, and lasts at least a second', () => {
    const now = Date.parse('2027-01-31T23:30:00.400Z');
    const todo = createSlice('Task', 't', now);
    assert.equal(todo.dtstart, '2027-01-31T23:30:00Z');
    assert.equal(todo.due, '2027-01-31T23:30:01Z');
    assert.equal(getParent(todo), 't');
    assert.equal(todo.categories, 'timetracker');
    assert.equal(readSlice(todo).isRunning, true);
    assert.equal(stopSlice(todo, now), true);
    assert.deepEqual([todo.status, todo.due, todo.percentComplete], ['COMPLETED', '2027-01-31T23:30:01Z', 100]);
    assert.equal(stopSlice(todo, now + 5000), false);
    assert.equal(todo.due, '2027-01-31T23:30:01Z');
});

for (const zone of ['Europe/Paris', 'America/Los_Angeles', 'Pacific/Auckland']) {
    test(`the months of the former slices are repaired in ${zone}`, () => {
        const before = process.env.TZ;
        process.env.TZ = zone;
        try {
            const at = (...parts) => new Date(...parts);
            const now = at(2027, 5, 15).getTime();
            // as stored by Android
            assert.deepEqual(read(former('2026-11-29T10:00:01', '2026-11-29T11:00:00'), now),
                [at(2026, 11, 29, 10, 0, 1), at(2026, 11, 29, 11)]);
            assert.deepEqual(read(former('2027-00-15T10:00:01', '2027-00-15T11:00:00'), now),
                [at(2027, 0, 15, 10, 0, 1), at(2027, 0, 15, 11)]);
            assert.deepEqual(read(former('2026-11-31T23:50:01', '2027-00-01T00:10:00'), now),
                [at(2026, 11, 31, 23, 50, 1), at(2027, 0, 1, 0, 10)]);
            // as Thunderbird replaced them
            assert.deepEqual(read(former('2026-12-15T10:00:01', '2026-12-15T11:00:00'), now),
                [at(2027, 0, 15, 10, 0, 1), at(2027, 0, 15, 11)]);
            const created = at(2026, 11, 31, 10).toISOString();
            assert.deepEqual(read(former('2026-12-01T10:00:01', '2026-12-01T11:00:00', { created }), now),
                [at(2026, 11, 31, 10, 0, 1), at(2026, 11, 31, 11)]);
            // March 30th, then from March 31st to April 1st
            const march = at(2027, 2, 30, 10).toISOString();
            assert.deepEqual(read(former('2027-03-02T10:00:01', '2027-03-02T11:00:00', { created: march }), now),
                [at(2027, 2, 30, 10, 0, 1), at(2027, 2, 30, 11)]);
            const lastDay = at(2027, 2, 31, 23, 50).toISOString();
            assert.deepEqual(read(former('2027-03-03T23:50:01', '2027-03-01T00:10:00', { created: lastDay }), now),
                [at(2027, 2, 31, 23, 50, 1), at(2027, 3, 1, 0, 10)]);
        } finally {
            if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
        }
    });
}

test('a repaired date is not in the future when another one is possible', () => {
    const now = new Date(2026, 11, 31, 18).getTime();
    const [start] = read(former('2026-12-01T10:00:01', '2026-12-01T11:00:00', { created: '2026-12-15T00:00:00Z' }), now);
    assert.deepEqual(start, new Date(2026, 11, 31, 10, 0, 1));
});

test('a former slice is converted once, and never runs again', () => {
    const todo = former('2026-11-29T10:00:01', '2026-11-29T10:30:00', { status: 'IN-PROCESS' });
    assert.equal(convertLegacy(todo, { parentTitle: 'Task', now: NOW }), true);
    const slice = readSlice(todo);
    assert.deepEqual([slice.isLegacy, slice.isRunning], [false, false]);
    assert.equal(slice.start, new Date(2026, 11, 29, 10, 0, 1).getTime());
    assert.match(todo.dtstart, /Z$/);
    const stored = JSON.stringify(todo.data);
    assert.equal(convertLegacy(todo, { parentTitle: 'Task', now: NOW }), false);
    assert.equal(JSON.stringify(todo.data), stored);
});

test('ordinary subtasks are not slices', () => {
    const utc = { dtstart: '2026-12-01T10:00:00Z', due: '2026-12-01T11:00:00Z' };
    assert.equal(read(former(utc.dtstart, utc.due)), null);
    assert.equal(read(former('2026-12-01', '2026-12-02')), null);
    assert.equal(read(former('2026-11-29T10:00:00', '2026-11-29T11:00:00', { summary: 'Typed dates' })), null);
    assert.equal(read(former('2026-11-29T10:00:01', '2026-11-29T11:00:00', { status: 'NEEDS-ACTION' })), null);
    assert.equal(read(vtodo({ status: 'COMPLETED', summary: 'Task' })), null);
});
