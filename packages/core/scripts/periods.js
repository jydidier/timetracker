/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * Days, weeks, months and years, in the time zone of the device. The weeks start on
 * Monday. Date does the computations: some days last 23 or 25 hours.
 */

export const UNITS = ['day', 'week', 'month', 'year'];

const at = (year, month, day) => new Date(year, month, day).getTime();

/** Start of the period `offset` periods after the one which contains a time. */
export const getStart = (unit, time, offset = 0) => {
    const date = new Date(time);
    const [year, month, day] = [date.getFullYear(), date.getMonth(), date.getDate()];
    switch (unit) {
        case 'day': return at(year, month, day + offset);
        case 'week': return at(year, month, day - (date.getDay() + 6) % 7 + 7 * offset);
        case 'month': return at(year, month + offset, 1);
        case 'year': return at(year + offset, 0, 1);
        default: throw new Error(`Unknown unit: ${unit}`);
    }
};

/** Part of { start, end } between two times, in milliseconds. */
export const getOverlap = ({ start, end }, from, to) => Math.max(0, Math.min(end, to) - Math.max(start, from));

/** Cuts { start, end } where a new period starts: calls back with (period, duration). */
export const split = ({ start, end }, unit, callback) => {
    for (let from = start; from < end;) {
        const to = Math.min(end, getStart(unit, from, 1));
        callback(getStart(unit, from), to - from);
        from = to;
    }
};
