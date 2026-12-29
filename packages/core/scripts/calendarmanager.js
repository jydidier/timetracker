/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Tasks of the chosen calendar, whatever the platform which provides them. */

import { Component } from './jcal.js';
import { calendars, items } from '../platform/platform.js';

const asTodo = ({ formats, item }) => new Component(formats?.jcal ?? item).first('vtodo');

export class CalendarManager {
    #id = null;

    setId(id) { this.#id = id; }

    /** Whether the calendar still exists, and its account answers. */
    async isAvailable() {
        return (await calendars.query({})).some(({ id }) => id === this.#id);
    }

    async getTasks() {
        const found = await items.query({ type: 'task', returnFormat: 'jcal', calendarId: this.#id });
        return found.map(asTodo).filter(Boolean);
    }

    /** Latest version of a task, or null if it no longer exists. */
    async getTask(uid) {
        try {
            const item = await items.get(this.#id, uid);
            return item ? asTodo(item) : null;
        } catch (error) {
            if (error.code === 'not-found') return null;
            throw error;
        }
    }

    /** Returns the identifier of the new task. */
    async createTask(todo) {
        const { id } = await items.create(this.#id, { type: 'task', format: 'jcal', item: todo.data });
        return id;
    }

    async updateTask(todo) {
        await items.update(this.#id, todo.uid, { format: 'jcal', item: todo.data });
    }

    async deleteTask(uid) {
        await items.remove(this.#id, uid);
    }

    /** Calls back after any change of any calendar, made here or elsewhere. */
    onChanged(callback) {
        for (const event of [items.onCreated, items.onUpdated, items.onRemoved]) event.addListener(callback);
    }
}
