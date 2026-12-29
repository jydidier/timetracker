/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import ICAL from '../vendor/ical.min.js';
import { createZoneConverter } from '../scripts/timezone.js';
import { showMessage } from '../scripts/toast.js';

const api = messenger.calendar;
const zones = createZoneConverter(ICAL);

const JCAL = { returnFormat: 'jcal' };

const isException = (component) => component[1].some(([name]) => name === 'recurrence-id');
const getTodos = (calendar) => calendar[2].filter(([name]) => name === 'vtodo');
const getMainTodo = (calendar) => getTodos(calendar).find(todo => !isException(todo)) ?? getTodos(calendar)[0];

/* only the task itself, without the occurrences modified apart, and with dates the pages understand */
const toPage = (item) => {
    if (item?.format !== 'jcal') return item;
    const [name, properties] = item.item;
    const todo = getMainTodo(item.item);
    const dates = todo[1].map(property => zones.toPage(item.item, property));
    return { ...item, item: [name, properties, [[todo[0], dates, todo[2]]]] };
};

export const calendars = api.calendars;

export const items = {
    onCreated: api.items.onCreated,
    onUpdated: api.items.onUpdated,
    onRemoved: api.items.onRemoved,

    async query({ calendarId, ...properties }) {
        // a single unknown calendar, such as a deleted one, would make everything fail
        if (Array.isArray(calendarId)) {
            const known = new Set((await calendars.query({})).map(({ id }) => id));
            calendarId = calendarId.filter(id => known.has(id));
            if (calendarId.length === 0) calendarId = undefined;
        }
        const found = await api.items.query(calendarId ? { ...properties, calendarId } : properties);
        return found.map(toPage);
    },

    get: async (calendarId, id) => toPage(await api.items.get(calendarId, id, JCAL)),

    create: (calendarId, properties) => api.items.create(calendarId, properties),

    async update(calendarId, id, { item: todo }) {
        const { item: stored } = await api.items.get(calendarId, id, JCAL);
        const storedTodo = getMainTodo(stored);
        const properties = todo[1].map(property => zones.fromPage(stored, storedTodo, property));
        const components = stored[2].map(component =>
            component === storedTodo ? [todo[0], properties, storedTodo[2]] : component);
        await api.items.update(calendarId, id, { format: 'jcal', item: [stored[0], stored[1], components] });
    },

    move: (fromCalendarId, id, toCalendarId) => api.items.move(fromCalendarId, id, toCalendarId),
    remove: (calendarId, id) => api.items.remove(calendarId, id)
};

export const i18n = browser.i18n;

export const storage = {
    get: async (key) => (await browser.storage.local.get(key))[key],
    set: (key, value) => browser.storage.local.set({ [key]: value })
};

export const saveFile = async (name, file) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    // the download has to start before
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
};

export const notifyError = (error) => {
    console.error(error);
    showMessage(`${i18n.getMessage('errorOther')} ${error?.message ?? error}`);
};

window.addEventListener('unhandledrejection', ({ reason }) => notifyError(reason));

export const setupPage = undefined;
