/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * Time slices: tasks (VTODO) marked with X-TIMETRACKER-TYPE:SLICE, from DTSTART to
 * DUE, in UTC. A slice is running as long as its status is IN-PROCESS.
 * Zimbra drops the DTSTART of a task without DUE: a slice always has both, and a copy of
 * its start in X-TIMETRACKER-START.
 * See "How time is stored" in docs/ARCHITECTURE.md.
 */

import { Todo } from './jcal.js';

const TYPE = 'x-timetracker-type';
const START = 'x-timetracker-start';
const SLICE = 'SLICE';
const CATEGORY = 'timetracker'; // lets the other applications filter the slices out
const RUNNING = 'IN-PROCESS';
const COMPLETED = 'COMPLETED';

const FLOATING = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)$/;
// more than the time difference between the ends of the Earth and UTC, less than a day
const SAME_DAY = 14.5 * 3600_000;

export const getProperty = (todo, name) => todo.data[1].find(property => property[0] === name)?.[3];

/* replaces the parameters too, such as the time zone of a former date */
const setProperty = (todo, name, type, value) => {
    todo.data[1] = todo.data[1].filter(property => property[0] !== name);
    todo.data[1].push([name, {}, type, value]);
};

const toUtc = (time) => new Date(time).toISOString().replace(/\.\d+Z$/, 'Z');
const setDate = (todo, name, time) => setProperty(todo, name, 'date-time', toUtc(time));

const toTime = (value) => value ? new Date(value).getTime() : NaN;

const getStart = (todo) => toTime(getProperty(todo, 'dtstart') ?? getProperty(todo, START));

const setStart = (todo, time) => {
    setDate(todo, 'dtstart', time);
    setProperty(todo, START, 'text', toUtc(time));
};

/* a relation without type leads to the parent */
const isParent = ([name, parameters, , value]) =>
    name === 'related-to' && value && (parameters.reltype ?? 'PARENT').toUpperCase() === 'PARENT';

/** Identifier of the parent of a task or of a slice, or null. */
export const getParent = (todo) =>
    todo.data[1].find(isParent)?.[3] || getProperty(todo, 'x-icanban-parent') || null;

/** Task to be stored; the parent is written as iCanban does. */
export const createTask = ({ title, description, parent, status = 'NEEDS-ACTION' }, now) => {
    const todo = new Todo();
    todo.summary = title;
    if (description) todo.description = description;
    todo.status = status;
    if (parent) {
        todo.relatedTo = parent;
        todo.xIcanbanParent = parent;
    }
    setDate(todo, 'created', now);
    return todo;
};

const mark = (todo) => {
    setProperty(todo, TYPE, 'text', SLICE);
    const isOurs = ([name, , , value]) => name === 'categories' && value === CATEGORY;
    if (!todo.data[1].some(isOurs)) todo.data[1].push(['categories', {}, 'text', CATEGORY]);
};

/* DUE has to be later than DTSTART, which a server may have dropped */
const setEnd = (todo, end) => {
    const start = getStart(todo);
    if (start) setDate(todo, 'dtstart', start);
    setDate(todo, 'due', Math.max(end, start + 1000 || end));
};

export const createSlice = (title, parent, now) => {
    const todo = createTask({ title, parent, status: RUNNING }, now);
    setStart(todo, now);
    setEnd(todo, now);
    mark(todo);
    return todo;
};

const complete = (todo, end) => {
    setEnd(todo, end);
    todo.status = COMPLETED;
    todo.percentComplete = 100;
    setDate(todo, 'completed', end);
};

/** Tells the other applications how long a running slice is. False if it no longer runs. */
export const saveProgress = (todo, now) => {
    if (todo.status !== RUNNING) return false;
    setEnd(todo, now);
    return true;
};

/** Ends a running slice. False if it no longer runs: its end is already known. */
export const stopSlice = (todo, now) => {
    if (todo.status !== RUNNING) return false;
    complete(todo, now);
    return true;
};

/*
 * Slices of the versions up to 0.6. They had no mark, dates in the time of the device
 * without saying so, and the number of the previous month: "2026-11-29" is
 * December 29th, "2026-00-15" January 15th.
 *
 * Android stores these texts as they are. Thunderbird replaces dates which do not
 * exist: December 31st, "2026-11-31", becomes "2026-12-01", which may also be
 * January 1st. Both are possible for the first days of some months.
 */
const possibleTimes = (value) => {
    const [, year, month, day, ...clock] = value.match(FLOATING).map(Number);
    const times = [new Date(year, month, day, ...clock).getTime()];
    const moved = new Date(year, month - 1, 0).getDate() + day;
    if (month > 0 && moved <= new Date(year, month, 0).getDate()) {
        times.push(new Date(year, month - 1, moved, ...clock).getTime());
    }
    return times;
};

const isLegacySlice = (todo, parentTitle) => {
    if (getProperty(todo, TYPE) || !getProperty(todo, 'x-icanban-parent')) return false;
    if (![RUNNING, COMPLETED].includes(todo.status)) return false;
    const start = getProperty(todo, 'dtstart') ?? '';
    if (!FLOATING.test(start) || !FLOATING.test(getProperty(todo, 'due') ?? '')) return false;
    // a subtask with dates typed by someone has no seconds; the task may have been renamed since
    return todo.summary === parentTitle || !start.endsWith(':00');
};

const readLegacy = (todo, now) => {
    const starts = possibleTimes(getProperty(todo, 'dtstart'));
    // Thunderbird gives the current time when it does not know when a task was created
    const created = toTime(getProperty(todo, 'created'));
    const start = starts.find(time => Math.abs(time - created) < SAME_DAY)
        ?? starts.find(time => time <= now) ?? starts[0];
    const ends = possibleTimes(getProperty(todo, 'due')).filter(time => time >= start);
    // a slice which was not stopped had been forgotten: only what was saved is known
    return { start, end: ends.length > 0 ? Math.min(...ends) : start, isRunning: false, isLegacy: true };
};

/**
 * Slice stored in a task: { start, end, isRunning, isLegacy }, times in milliseconds,
 * or null for an ordinary task.
 */
export const readSlice = (todo, { parentTitle, now = Date.now() } = {}) => {
    if (isLegacySlice(todo, parentTitle)) return readLegacy(todo, now);
    if (getProperty(todo, TYPE) !== SLICE) return null;
    return {
        start: getStart(todo),
        // without DUE, it was completed by another application
        end: toTime(getProperty(todo, 'due') ?? getProperty(todo, 'completed')),
        isRunning: todo.status === RUNNING,
        isLegacy: false
    };
};

/** Duration of a slice, in milliseconds. */
export const getDuration = ({ start, end, isRunning }, now) => Math.max(0, (isRunning ? now : end) - start) || 0;

/** Rewrites a slice of the former versions. False if it is not one. */
export const convertLegacy = (todo, options) => {
    const slice = readSlice(todo, options);
    if (!slice?.isLegacy) return false;
    setStart(todo, slice.start);
    complete(todo, slice.end);
    mark(todo);
    return true;
};
