/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Tasks of the chosen calendar, whatever the platform which provides them. */
import { calendars, items } from '../platform/platform.js';

class CalendarManager {
    #id = null;

    constructor(id) {
        this.#id = id;
    }

    setId(id) {
        this.#id = id;
    }

    async getCalendars(capability) {
        return await calendars.query(capability);
    }

    /* every calendar when none has been chosen */
    async getTasks() {
        const query = { type: 'task', returnFormat: 'jcal' };
        return await items.query(this.#id ? { ...query, calendarId: this.#id } : query);
    }

    /** Returns the identifier of the new task. */
    async createTask(task) {
        const { id } = await items.create(this.#id, { type: 'task', format: 'jcal', item: task.data });
        return id;
    }

    async updateTask(task) {
        await items.update(this.#id, task.uid, { format: 'jcal', item: task.data });
    }

    async deleteTask(uid) {
        await items.remove(this.#id, uid);
    }

    onCreated(callback) { items.onCreated.addListener(callback); }
    onUpdated(callback) { items.onUpdated.addListener(callback); }
    onRemoved(callback) { items.onRemoved.addListener(callback); }
}

export {CalendarManager};
