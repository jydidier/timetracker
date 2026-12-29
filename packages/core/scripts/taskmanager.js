/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Tasks of a calendar with their time slices. No access to the page. */

import {
    convertLegacy, createSlice, createTask, getDuration, getParent, getPeriods, isMergeable, mergeSlices, readSlice,
    restart, saveProgress, stopSlice, writePeriods
} from './slices.js';
import { getOverlap, getStart, split } from './periods.js';

const text = (value) => (value ?? '').replaceAll('\r\n', '\n');

const FIELDS = {
    title: { read: todo => text(todo.summary), write: (todo, value) => { todo.summary = value; } },
    description: { read: todo => text(todo.description), write: (todo, value) => { todo.description = value; } }
};

/* the start is NaN when a server lost it */
const isSame = (a, b) => a.isRunning === b.isRunning && Object.is(a.start, b.start) && (a.isRunning || a.end === b.end);

/* periods of a slice as they are shown to the user */
const toTimes = ({ start, isRunning, isLegacy, periods }, now) =>
    (isRunning ? [{ start, end: now }] : periods).map(period => ({ ...period, isRunning, isLegacy }));

/**
 * calendar: see calendarmanager.js. Emits "change" after each operation, even a failed
 * one. The calendar is always written first: what is shown is what is stored.
 *
 * A task is { uid, title, description, parent, children, slices }.
 */
export class TaskManager extends EventTarget {
    #calendar;
    #now;
    #todos = new Map(); // identifier -> jCal task, slices included
    #tasks = new Map();
    #roots = [];
    #queue = Promise.resolve();

    /** Whether several tasks may run at once. */
    isParallel = false;

    constructor(calendar, { now = Date.now } = {}) {
        super();
        this.#calendar = calendar;
        this.#now = now;
    }

    get roots() { return this.#roots; }
    getTask(uid) { return this.#tasks.get(uid); }

    #slices() { return Array.from(this.#tasks.values()).flatMap(({ slices }) => slices); }

    /* a task and its subtasks, at any level, or every task */
    #family(uid) {
        if (uid === undefined) return Array.from(this.#tasks.values());
        const task = this.getTask(uid);
        return task ? [task, ...task.children.flatMap(child => this.#family(child.uid))] : [];
    }

    /** Whether a task or one of its subtasks is running; any task without `uid`. */
    hasRunning(uid) { return this.#family(uid).some(task => this.isRunning(task.uid)); }
    countLegacy() { return this.#slices().filter(({ isLegacy }) => isLegacy).length; }

    isRunning(uid) { return this.getTask(uid)?.slices.some(({ isRunning }) => isRunning) ?? false; }

    /** Time spent on a task and on its subtasks, in milliseconds. */
    getElapsedTime(uid, now = this.#now()) {
        const { slices, children } = this.getTask(uid) ?? { slices: [], children: [] };
        return slices.reduce((sum, slice) => sum + getDuration(slice, now), 0)
            + children.reduce((sum, child) => sum + this.getElapsedTime(child.uid, now), 0);
    }

    /** Time since a task was started, in milliseconds, or null when it is not running. */
    getRunningTime(uid, now = this.#now()) {
        const running = (this.getTask(uid)?.slices ?? []).filter(({ isRunning }) => isRunning);
        return running.length > 0 ? Math.max(...running.map(slice => getDuration(slice, now))) : null;
    }

    /** Time spent between two times on a task and on its subtasks, or on all the tasks, in milliseconds. */
    getTimeBetween(from, to, { uid, now = this.#now() } = {}) {
        return this.#family(uid).flatMap(({ slices }) => slices).flatMap(slice => getPeriods(slice, now))
            .reduce((sum, period) => sum + getOverlap(period, from, to), 0);
    }

    /* titles from the top task to this one */
    #path({ title, parent }, seen = new Set()) {
        const task = seen.has(parent) ? null : this.#tasks.get(parent);
        return [...task ? this.#path(task, seen.add(parent)) : [], title];
    }

    /**
     * Time spent by day, week, month or year, on a task and its subtasks or on all the tasks, the latest first:
     * { start, total, tasks: [{ uid, path, duration }] }, without the empty ones.
     */
    getPeriods(unit, { uid, now = this.#now() } = {}) {
        const found = new Map();
        for (const task of this.#family(uid)) {
            for (const period of task.slices.flatMap(slice => getPeriods(slice, now))) {
                split(period, unit, (start, duration) => {
                    if (!found.has(start)) found.set(start, new Map());
                    const durations = found.get(start);
                    durations.set(task, (durations.get(task) ?? 0) + duration);
                });
            }
        }
        return Array.from(found, ([start, durations]) => ({
            start,
            total: Array.from(durations.values()).reduce((sum, duration) => sum + duration, 0),
            tasks: Array.from(durations, ([task, duration]) => ({ uid: task.uid, path: this.#path(task), duration }))
                .sort((a, b) => b.duration - a.duration)
        })).sort((a, b) => b.start - a.start);
    }

    /**
     * Every task, each followed by its subtasks, with its own periods of work, the first ones
     * first: { uid, path, description, periods: [{ start, end, isRunning }] }.
     */
    getWork(now = this.#now()) {
        return this.#roots.flatMap(({ uid }) => this.#family(uid)).map(task => ({
            uid: task.uid,
            path: this.#path(task),
            description: task.description,
            periods: task.slices
                .flatMap(slice => getPeriods(slice, now).map(period => ({ ...period, isRunning: slice.isRunning })))
                .sort((a, b) => a.start - b.start)
        }));
    }

    /* One at a time: neither a double click nor a refresh may overlap a change. */
    #enqueue(operation) {
        const result = this.#queue.then(async () => {
            try {
                return await operation();
            } finally {
                this.#arrange();
                this.dispatchEvent(new Event('change'));
            }
        });
        this.#queue = result.catch(() => {});
        return result;
    }

    #parentTitle(todo) { return this.#todos.get(getParent(todo))?.summary; }

    #arrange() {
        const now = this.#now();
        this.#tasks = new Map();
        const slices = [];
        for (const [uid, todo] of this.#todos) {
            const slice = readSlice(todo, { parentTitle: this.#parentTitle(todo), now });
            if (slice) {
                slices.push({ uid, parent: getParent(todo), ...slice });
            } else {
                this.#tasks.set(uid, {
                    uid, title: FIELDS.title.read(todo), description: FIELDS.description.read(todo),
                    parent: getParent(todo), children: [], slices: []
                });
            }
        }
        for (const slice of slices) this.#tasks.get(slice.parent)?.slices.push(slice);
        for (const task of this.#tasks.values()) {
            // a merge which was interrupted leaves some periods in two slices
            const seen = new Set();
            const isNew = ({ start, end }) => !seen.has(`${start}/${end}`) && Boolean(seen.add(`${start}/${end}`));
            for (const slice of task.slices) {
                if (!slice.isRunning) slice.periods = slice.periods.filter(isNew);
            }
        }

        // a task is shown at the top when its parent is missing, or is one of its own subtasks
        this.#roots = [];
        for (const task of this.#tasks.values()) {
            const parent = this.#tasks.get(task.parent);
            const isLoop = (ancestor) => {
                const seen = new Set();
                for (; ancestor && !seen.has(ancestor); ancestor = this.#tasks.get(ancestor.parent)) {
                    if (ancestor === task) return true;
                    seen.add(ancestor);
                }
                return false;
            };
            if (!parent || isLoop(parent)) this.#roots.push(task);
            else parent.children.push(task);
        }
        // the calendars give them in any order, which changes after an edit
        const byTitle = (a, b) => a.title.localeCompare(b.title) || (a.uid < b.uid ? -1 : 1);
        for (const list of [this.#roots, ...Array.from(this.#tasks.values(), ({ children }) => children)]) {
            list.sort(byTitle);
        }
    }

    async #create(todo) {
        todo.uid = await this.#calendar.createTask(todo);
        this.#todos.set(todo.uid, todo);
        return todo.uid;
    }

    /* Starts from the stored version, which may have changed; `change` returns false to leave it. */
    async #modify(uid, change) {
        const todo = await this.#calendar.getTask(uid);
        if (!todo) {
            this.#todos.delete(uid);
            return false;
        }
        const isChanged = change(todo) !== false;
        if (isChanged) await this.#calendar.updateTask(todo);
        this.#todos.set(uid, todo);
        return isChanged;
    }

    refresh() {
        return this.#enqueue(async () => {
            const todos = await this.#calendar.getTasks();
            this.#todos = new Map(todos.map(todo => [todo.uid, todo]));
        });
    }

    /** Forgets the tasks, when their calendar is no longer the chosen one. */
    clear() {
        return this.#enqueue(async () => { this.#todos = new Map(); });
    }

    /** Creates a task, or a subtask when `parent` is given. Returns its identifier. */
    create(fields) {
        return this.#enqueue(() => this.#create(createTask(fields, this.#now())));
    }

    /**
     * Writes the fields which differ between `before`, what the user was shown, and `after`.
     * mayOverwrite() is asked when one of them was also changed elsewhere meanwhile.
     * Returns "saved", "refused" or "missing".
     */
    edit(uid, before, after, mayOverwrite = () => false) {
        const changed = Object.keys(after).filter(name => after[name] !== before[name]);
        if (changed.length === 0) return Promise.resolve('saved');
        return this.#enqueue(async () => {
            let isRefused = false;
            await this.#modify(uid, todo => {
                const isConflict = changed.some(name =>
                    ![before[name], after[name]].includes(FIELDS[name].read(todo)));
                isRefused = isConflict && !mayOverwrite();
                if (isRefused) return false;
                changed.forEach(name => FIELDS[name].write(todo, after[name]));
            });
            if (!this.#todos.has(uid)) return 'missing';
            return isRefused ? 'refused' : 'saved';
        });
    }

    /* returns the identifiers of the tasks */
    async #stop(slices, now) {
        const running = slices.filter(({ isRunning }) => isRunning);
        for (const { uid } of running) await this.#modify(uid, todo => stopSlice(todo, now));
        return Array.from(new Set(running.map(({ parent }) => parent)));
    }

    /*
     * Merges the ended slices of a task which started the same day, to keep one task a day
     * in the calendar. The merged one is written before the others are deleted: nothing is
     * lost if that fails, and the next merge ends the work.
     */
    async #merge(uid) {
        const days = new Map();
        for (const slice of this.getTask(uid)?.slices ?? []) {
            if (!isMergeable(this.#todos.get(slice.uid))) continue;
            const day = getStart('day', slice.start);
            days.set(day, [...days.get(day) ?? [], slice]);
        }
        for (const [day, slices] of days) {
            if (slices.length < 2) continue;
            const latest = [];
            for (const slice of slices) {
                const todo = await this.#calendar.getTask(slice.uid);
                if (!todo) this.#todos.delete(slice.uid);
                else if (isMergeable(todo) && getParent(todo) === uid && getStart('day', readSlice(todo).start) === day) {
                    latest.push(todo);
                }
            }
            if (latest.length < 2) continue;
            const [first, ...others] = latest.sort((a, b) =>
                readSlice(a).start - readSlice(b).start || (a.uid < b.uid ? -1 : 1));
            mergeSlices(first, others);
            await this.#calendar.updateTask(first);
            this.#todos.set(first.uid, first);
            for (const other of others) {
                await this.#calendar.deleteTask(other.uid);
                this.#todos.delete(other.uid);
            }
        }
    }

    /* `operation` returns the identifiers of the stopped tasks: they are shown as such before the merge */
    async #stopThenMerge(operation) {
        const uids = await this.#enqueue(operation);
        if (uids.length === 0) return;
        await this.#enqueue(async () => { for (const uid of uids) await this.#merge(uid); });
    }

    /**
     * Periods of work of a task, without its subtasks, the latest first:
     * { start, end, isRunning, isLegacy }. The start is NaN when a server lost it.
     */
    getTimes(uid, now = this.#now()) {
        const place = ({ start, end }) => Number.isFinite(start) ? start : end;
        return (this.getTask(uid)?.slices ?? []).flatMap(slice => toTimes(slice, now))
            .sort((a, b) => place(b) - place(a));
    }

    /** Whether a period would count some time twice; `before` is the one it replaces. */
    isOverlapping(uid, before, after, now = this.#now()) {
        return this.getTimes(uid, now).some(time =>
            !(before && isSame(time, before)) && getOverlap(time, after.start, after.end ?? now) > 0);
    }

    /**
     * Replaces a period given by getTimes() by { start, end }. Without `before` it is added,
     * without `after` deleted. A running one goes on when `end` is null, else it is stopped.
     * Returns "saved", or "missing" when it was changed elsewhere meanwhile.
     */
    async changeTime(uid, before, after) {
        const now = this.#now();
        let result = 'missing';
        await this.#stopThenMerge(async () => {
            const task = this.getTask(uid);
            if (!task) return [];
            if (!before) {
                const todo = createSlice(task.title, uid, after.start);
                writePeriods(todo, [after]);
                await this.#create(todo);
                result = 'saved';
                return [uid];
            }
            let replacement = after;
            // a merge which was interrupted leaves some periods in two slices
            for (const id of task.slices.map(slice => slice.uid)) {
                const todo = await this.#calendar.getTask(id);
                const slice = todo && readSlice(todo);
                if (!slice || slice.isLegacy || !toTimes(slice, now).some(time => isSame(time, before))) continue;
                const others = toTimes(slice, now).filter(time => !isSame(time, before));
                const periods = replacement ? [...others, replacement] : others;
                if (periods.length === 0) {
                    await this.#calendar.deleteTask(id);
                    this.#todos.delete(id);
                } else {
                    if (replacement && replacement.end === null) restart(todo, replacement.start, now);
                    else writePeriods(todo, periods);
                    await this.#calendar.updateTask(todo);
                    this.#todos.set(id, todo);
                }
                replacement = null;
                result = 'saved';
            }
            return [uid];
        });
        return result;
    }

    /** Starts a task, once the other ones are stopped unless isParallel. */
    start(uid) {
        const now = this.#now(); // when the user asked, not when the server answered
        return this.#stopThenMerge(async () => {
            const task = this.getTask(uid);
            if (!task) return [];
            const others = this.isParallel ? [] : this.#slices().filter(slice => slice.parent !== uid);
            const stopped = await this.#stop(others, now);
            if (!this.isRunning(uid)) await this.#create(createSlice(task.title, uid, now));
            return stopped;
        });
    }

    stop(uid) {
        const now = this.#now();
        return this.#stopThenMerge(() => this.#stop(this.getTask(uid)?.slices ?? [], now));
    }

    stopAll() {
        const now = this.#now();
        return this.#stopThenMerge(() => this.#stop(this.#slices(), now));
    }

    /** Writes the current duration of the running slices, for the other applications. */
    saveProgress() {
        return this.#enqueue(async () => {
            for (const { uid, isRunning } of this.#slices()) {
                if (isRunning) await this.#modify(uid, todo => saveProgress(todo, this.#now()));
            }
        });
    }

    /** Identifiers of what is deleted with a task, itself included and last. */
    #stored(task) {
        return [...task.children.flatMap(child => this.#stored(child)), ...task.slices.map(({ uid }) => uid), task.uid];
    }

    /** Number of subtasks of a task, at any level. */
    countSubtasks(uid) {
        return (this.getTask(uid)?.children ?? []).reduce((sum, child) => sum + 1 + this.countSubtasks(child.uid), 0);
    }

    /** Deletes a task with its subtasks and slices. After a failure, it can be asked again. */
    remove(uid) {
        return this.#enqueue(async () => {
            const task = this.getTask(uid);
            if (!task) return;
            for (const id of this.#stored(task)) {
                // it may have been deleted elsewhere
                if (await this.#calendar.getTask(id)) await this.#calendar.deleteTask(id);
                this.#todos.delete(id);
            }
        });
    }

    /** Repairs the slices of the former versions in the calendar. */
    convertLegacy() {
        return this.#enqueue(async () => {
            for (const { uid, isLegacy } of this.#slices()) {
                if (!isLegacy) continue;
                await this.#modify(uid, todo =>
                    convertLegacy(todo, { parentTitle: this.#parentTitle(todo), now: this.#now() }));
            }
        });
    }
}
