/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * Conversions between the calendar objects stored on a CalDAV server and the
 * jCal items the core pages work with.
 */
import ICAL from 'ical.js';
import { DATE_PROPERTIES, createZoneConverter } from '@timetracker/core/timezone.js';

const zones = createZoneConverter(ICAL);
const DROPPED_WHEN_EMPTY = new Set(['categories', 'related-to', 'x-icanban-parent']);

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

const getProperty = (todo, name) => todo[1].find(property => property[0] === name);

const removeProperty = (todo, name) => {
    todo[1] = todo[1].filter(property => property[0] !== name);
};

const setProperty = (todo, name, type, value) => {
    removeProperty(todo, name);
    todo[1].push([name, {}, type, value]);
};

/* The main task of an object, not one of the modified occurrences. */
export const findTodo = (calendar) => {
    const todos = calendar[2].filter(component => component[0] === 'vtodo');
    return todos.find(todo => !getProperty(todo, 'recurrence-id')) ?? todos[0] ?? null;
};

export const getUid = (todo) => getProperty(todo, 'uid')?.[3];

/** Calendar object (jCal) -> jCal given to the pages, holding a single task. */
export const toItem = (calendar) => {
    const todo = structuredClone(findTodo(calendar));
    todo[1] = todo[1].flatMap(property => {
        const [name, parameters, type, ...values] = property;
        if (name === 'categories') {
            return values.map(value => [name, parameters, type, value]);
        }
        return [zones.toPage(calendar, property)];
    });
    return ['vcalendar', structuredClone(calendar[1]), [todo]];
};

const cleanDate = ([name, parameters, , value]) => {
    if (/^\d{4}-\d\d-\d\d$/.test(value)) return [name, parameters, 'date', value];
    const cleaned = value.replace(/\.\d+(?=Z$|$)/, '');
    const { tzid, ...others } = parameters;
    return [name, cleaned.endsWith('Z') ? others : parameters, 'date-time', cleaned];
};

/** Makes a task coming from the pages valid; `original` is the stored calendar, if any. */
export const fromPage = (todo, original = null) => {
    const result = structuredClone(todo);
    const storedTodo = original && findTodo(original);

    result[1] = result[1].filter(([name, , , value]) =>
        value !== null && value !== undefined && !(DROPPED_WHEN_EMPTY.has(name) && value === '')
    ).map(property => {
        const [name, parameters, type, value] = property;
        if (name === 'categories') return [name, parameters, 'text', value];
        if (name === 'x-icanban-parent') return [name, parameters, 'unknown', value];
        if (!DATE_PROPERTIES.has(name)) return property;

        const restored = storedTodo ? zones.fromPage(original, storedTodo, property) : property;
        return restored === property ? cleanDate(property) : restored;
    });

    if (getProperty(result, 'due')) removeProperty(result, 'duration');

    if (getProperty(result, 'status')?.[3] === 'COMPLETED') {
        if (!getProperty(result, 'completed')) setProperty(result, 'completed', 'date-time', now());
    } else {
        removeProperty(result, 'completed');
    }

    if (!getUid(result)) setProperty(result, 'uid', 'text', crypto.randomUUID());
    if (!getProperty(result, 'created')) setProperty(result, 'created', 'date-time', now());
    setProperty(result, 'dtstamp', 'date-time', now());
    setProperty(result, 'last-modified', 'date-time', now());
    if (original) {
        setProperty(result, 'sequence', 'integer', (getProperty(result, 'sequence')?.[3] ?? 0) + 1);
    }
    return result;
};

/** Stored calendar in which the main task has been replaced. */
export const replaceTodo = (calendar, todo) => {
    const current = findTodo(calendar);
    return [
        calendar[0],
        calendar[1],
        calendar[2].map(component => component === current ? todo : component)
    ];
};

export const newCalendar = (todo) => ['vcalendar', [
    ['version', {}, 'text', '2.0'],
    ['prodid', {}, 'text', '-//timetracker//timetracker-android//EN']
], [todo]];

export const parse = (text) => {
    const parsed = ICAL.parse(text);
    return Array.isArray(parsed[0]) ? parsed[0] : parsed;
};
export const stringify = (calendar) => ICAL.stringify(calendar);
