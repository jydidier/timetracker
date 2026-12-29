/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Contents of the Excel report, for write-excel-file. No access to the page. */

import { getStart, split, UNITS } from './periods.js';

const DAY = 24 * 3600_000;
const MAX_TEXT = 32767; // of a cell, in Excel
// what XML does not allow would make the file unreadable
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

const text = (value) => ({ type: String, value: value.replace(FORBIDDEN, '').slice(0, MAX_TEXT) });
/* a number of days, so that Excel can add them; more than 24 hours are shown as such */
const duration = (value) => ({ type: Number, value: value / DAY, format: '[h]:mm:ss' });
/* Excel has no time zone: the time of the device is written as if it were UTC */
const date = (time, format) =>
    ({ type: Date, value: new Date(time - new Date(time).getTimezoneOffset() * 60_000), format });
const day = (time) => date(time, 'yyyy-mm-dd');
const moment = (time) => date(time, 'yyyy-mm-dd hh:mm:ss');

const createSheet = (sheet, columns, rows) => ({
    sheet,
    data: [columns.map(([value]) => ({ type: String, value, fontWeight: 'bold' })), ...rows],
    columns: columns.map(([, width]) => ({ width })),
    stickyRowsCount: 1
});

/** Three sheets: the tasks with their totals, the time by day, and each period of work. */
export const createSheets = (manager, translate, now = Date.now()) => {
    const tasks = manager.getWork(now).map(task => ({ ...task, title: task.path.join(' › ') }));
    const current = UNITS.map(unit => [getStart(unit, now), getStart(unit, now, 1)]);
    const getTimes = (uid) => [...current, [-Infinity, Infinity]]
        .map(([from, to]) => duration(manager.getTimeBetween(from, to, { uid, now })));
    const label = (key) => translate(key).trim();

    const summary = tasks.map(({ uid, title, description, periods }) => [
        text(title), ...getTimes(uid),
        duration(periods.reduce((sum, { start, end }) => sum + end - start, 0)),
        periods.length > 0 ? moment(periods[0].start) : null,
        periods.length > 0 ? moment(Math.max(...periods.map(({ end }) => end))) : null,
        text(description)
    ]);
    const all = getTimes().map(cell => ({ ...cell, fontWeight: 'bold' }));
    summary.push([{ ...text(label('allTasks')), fontWeight: 'bold' }, ...all, all.at(-1)]);

    const days = tasks.flatMap(({ title, periods }) => {
        const durations = new Map();
        for (const period of periods) {
            split(period, 'day', (start, time) => durations.set(start, (durations.get(start) ?? 0) + time));
        }
        return Array.from(durations, ([start, time]) => ({ start, title, time }));
    }).sort((a, b) => a.start - b.start);

    const work = tasks.flatMap(({ title, periods }) => periods.map(period => ({ title, ...period })))
        .sort((a, b) => a.start - b.start);

    const task = [label('taskColumn'), 40];
    const time = [label('timeColumn'), 12];
    return [
        createSheet(label('tasksSheet'), [
            task, ...UNITS.map(unit => [label(`${unit}Current`), 14]), [label('totalLabel'), 14],
            [label('ownTimeColumn'), 20], [label('firstStartColumn'), 20], [label('lastEndColumn'), 20],
            [label('descriptionField'), 50]
        ], summary),
        createSheet(label('daysSheet'), [[label('dayUnit'), 12], task, time],
            days.map(({ start, title, time }) => [day(start), text(title), duration(time)])),
        createSheet(label('periodsSheet'), [task, [label('startColumn'), 20], [label('endColumn'), 20], time],
            work.map(({ title, start, end, isRunning }) =>
                // the end of a running task is not known yet
                [text(title), moment(start), isRunning ? null : moment(end), duration(end - start)]))
    ];
};

/** For instance timetracker-2026-12-29.xlsx */
export const getFileName = (now = Date.now()) => `timetracker-${day(now).value.toISOString().slice(0, 10)}.xlsx`;
