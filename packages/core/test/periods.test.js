/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { getOverlap, getStart, split } from '@timetracker/core/periods.js';

const HOUR = 3600_000;
const zone = process.env.TZ;
before(() => { process.env.TZ = 'Europe/Paris'; });
after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
const at = (...parts) => new Date(...parts).getTime();
const cut = (unit, start, end) => {
    const parts = [];
    split({ start, end }, unit, (period, duration) => parts.push([period, duration / HOUR]));
    return parts;
};

test('the periods start at midnight, and the weeks on Monday', () => {
    const sunday = at(2027, 0, 3, 15); // the last day of a week which started in 2026
    assert.equal(getStart('day', sunday), at(2027, 0, 3));
    assert.equal(getStart('week', sunday), at(2026, 11, 28));
    assert.equal(getStart('week', at(2027, 0, 4)), at(2027, 0, 4));
    assert.equal(getStart('month', sunday, -1), at(2026, 11, 1));
    assert.equal(getStart('year', sunday, 1), at(2028, 0, 1));
});

test('the time is split at midnight, even when a day lasts 23 or 25 hours', () => {
    assert.deepEqual(cut('day', at(2026, 11, 31, 23), at(2027, 0, 1, 2)), [[at(2026, 11, 31), 1], [at(2027, 0, 1), 2]]);
    assert.deepEqual(cut('year', at(2026, 11, 31, 23), at(2027, 0, 1, 2)), [[at(2026, 0, 1), 1], [at(2027, 0, 1), 2]]);
    assert.deepEqual(cut('week', at(2026, 11, 31, 23), at(2027, 0, 1, 2)), [[at(2026, 11, 28), 3]]);
    assert.deepEqual(cut('day', at(2027, 2, 28), at(2027, 2, 29)), [[at(2027, 2, 28), 23]]);
    assert.deepEqual(cut('day', at(2027, 9, 31), at(2027, 10, 1)), [[at(2027, 9, 31), 25]]);
    assert.deepEqual(cut('day', NaN, NaN), []);
});

test('the part of a period between two times', () => {
    assert.equal(getOverlap({ start: 10, end: 20 }, 15, 30), 5);
    assert.equal(getOverlap({ start: 10, end: 20 }, 20, 30), 0);
});
