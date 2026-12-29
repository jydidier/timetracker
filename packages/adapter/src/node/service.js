/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { DAVClient } from 'tsdav';
import { getAuthOptions } from './auth.js';
import { ServiceError, checkResponse, toServiceError } from './errors.js';
import * as vtodo from './vtodo.js';

// a server has to start answering each request within this time
const ANSWER_TIMEOUT = 15_000;

/* Signal aborting the operations of the current request of the pages. */
const deadlines = new AsyncLocalStorage();

/** Runs an operation whose requests, even those not sent yet, are given up after a time. */
export const withDeadline = (timeout, operation) => deadlines.run(AbortSignal.timeout(timeout), operation);

const DEFAULT_COLOR = '#3584e4';

const TODO_FILTER = [{
    'comp-filter': {
        _attributes: { name: 'VCALENDAR' },
        'comp-filter': { _attributes: { name: 'VTODO' } }
    }
}];

const createDavClient = (account, fetch) => new DAVClient({
    serverUrl: account.serverUrl,
    defaultAccountType: 'caldav',
    fetch,
    ...getAuthOptions(account)
});

const text = (value) => typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

/** One account: its connection and the last known state of its calendars. */
class Session {
    #account;
    #createClient;
    #client = null;
    #calendars = null; // Map: id -> { id, remote, objects: Map uid -> { url, etag, calendar } }
    #stale = true;
    #queue = Promise.resolve();
    #answerTimeout;
    #current = null; // { controller, signal } of the running operation

    constructor(account, { createClient, answerTimeout }) {
        this.#account = account;
        this.#createClient = createClient;
        this.#answerTimeout = answerTimeout;
    }

    /* Operations run one at a time, so that a refresh never overlaps a change. */
    #enqueue(operation) {
        const deadline = deadlines.getStore();
        const result = this.#queue.then(() => this.#run(operation, deadline));
        this.#queue = result.catch(() => {});
        return result;
    }

    async #run(operation, deadline) {
        const controller = new AbortController();
        const signal = deadline ? AbortSignal.any([deadline, controller.signal]) : controller.signal;
        this.#current = { controller, signal };
        try {
            signal.throwIfAborted(); // it may have waited for too long
            return await operation();
        } catch (error) {
            const isLate = signal.aborted;
            controller.abort(); // the other requests of the operation, if any
            throw isLate ? new ServiceError('network', 'The server does not answer', { cause: error })
                : toServiceError(error);
        }
    }

    /* A server which does not answer one request is not sent the next ones of the operation. */
    #fetch = async (url, options) => {
        const { controller, signal } = this.#current;
        const timer = setTimeout(() => controller.abort(), this.#answerTimeout);
        try {
            return await fetch(url, { ...options, signal });
        } finally {
            clearTimeout(timer);
        }
    };

    async #connect() {
        if (this.#client) return this.#client;
        const client = await this.#createClient(this.#account, this.#fetch);
        try {
            await client.login();
        } catch (error) {
            // servers without discovery: the given address is the calendar home
            if (!/cannot find (principal|home)Url/.test(error.message)) throw error;
            const url = this.#account.serverUrl;
            client.account = { serverUrl: url, rootUrl: url, principalUrl: url, homeUrl: url, accountType: 'caldav' };
        }
        this.#client = client;
        return client;
    }

    /* Only downloads the tasks which are new or whose ETag changed since `known`. */
    async #loadObjects(client, remote, known = new Map()) {
        const knownByUrl = new Map(Array.from(known.values(), object => [object.url, object]));
        const base = remote.url.endsWith('/') ? remote.url : `${remote.url}/`;
        const listed = await client.calendarQuery({
            url: remote.url, props: { 'd:getetag': {} }, filters: TODO_FILTER, depth: '1'
        });
        const etags = new Map(listed.filter(({ href }) => href)
            .map(({ href, props }) => [new URL(href, base).href, String(props?.getetag ?? '')]));
        const isKnown = (url) => etags.get(url) && knownByUrl.get(url)?.etag === etags.get(url);
        const changed = Array.from(etags.keys()).filter(url => !isKnown(url));
        const found = changed.length === 0 ? [] : await client.fetchCalendarObjects({
            calendar: remote, objectUrls: changed, urlFilter: () => true
        });

        const objects = new Map();
        const add = (object) => {
            const todo = vtodo.findTodo(object.calendar);
            if (todo) objects.set(vtodo.getUid(todo), object);
        };
        Array.from(etags.keys()).filter(isKnown).forEach(url => add(knownByUrl.get(url)));
        for (const { url, etag, data } of found) {
            try {
                add({ url, etag, calendar: vtodo.parse(data) });
            } catch (error) {
                console.warn(`Ignoring unreadable task ${url}: ${error.message}`);
            }
        }
        return objects;
    }

    async #refresh() {
        const client = await this.#connect();
        const remotes = (await client.fetchCalendars()).filter(({ components }) =>
            !components?.length || components.includes('VTODO'));

        const calendars = new Map();
        await Promise.all(remotes.map(async remote => {
            const id = createHash('sha256').update(`${this.#account.id} ${remote.url}`).digest('hex').slice(0, 32);
            const known = this.#calendars?.get(id);
            const unchanged = known && remote.ctag && known.remote.ctag === remote.ctag;
            calendars.set(id, {
                id,
                remote,
                objects: unchanged ? known.objects : await this.#loadObjects(client, remote, known?.objects)
            });
        }));
        this.#calendars = calendars;
        this.#stale = false;
        return calendars;
    }

    async #load() {
        return this.#stale ? this.#refresh() : this.#calendars;
    }

    async #find(calendarId, uid) {
        const calendar = (await this.#load()).get(calendarId);
        const object = calendar?.objects.get(uid);
        if (!object) throw new ServiceError('not-found', `Task ${uid} not found`);
        return { calendar, object };
    }

    /* The known state is outdated after a change, even a failed one. */
    #change(operation) {
        return this.#enqueue(async () => {
            try {
                return await operation();
            } finally {
                this.#stale = true;
            }
        });
    }

    #describe({ id, remote }) {
        return {
            id,
            type: 'caldav',
            name: text(remote.displayName) ?? decodeURIComponent(remote.url.replace(/\/$/, '').split('/').pop()),
            color: text(remote.calendarColor) ?? DEFAULT_COLOR,
            url: remote.url,
            accountId: this.#account.id
        };
    }

    calendars() {
        return this.#enqueue(async () => Array.from((await this.#load()).values(), c => this.#describe(c)));
    }

    items(calendarIds) {
        return this.#enqueue(async () => {
            const items = [];
            for (const { id, objects } of (await this.#refresh()).values()) {
                if (calendarIds && !calendarIds.includes(id)) continue;
                for (const uid of objects.keys()) items.push(this.#toItem(id, uid, objects.get(uid)));
            }
            return items;
        });
    }

    item(calendarId, uid) {
        return this.#enqueue(async () => {
            const { object } = await this.#find(calendarId, uid);
            return this.#toItem(calendarId, uid, object);
        });
    }

    #toItem(calendarId, uid, object) {
        return { id: uid, calendarId, type: 'task', format: 'jcal', item: vtodo.toItem(object.calendar) };
    }

    async #put(calendarId, calendar, uid) {
        const target = (await this.#load()).get(calendarId);
        if (!target) throw new ServiceError('not-found', `Calendar ${calendarId} not found`);
        const client = await this.#connect();
        checkResponse(await client.createCalendarObject({
            calendar: target.remote,
            filename: `${encodeURIComponent(uid)}.ics`,
            iCalString: vtodo.stringify(calendar)
        }), 'Creating the task');
    }

    create(calendarId, todo) {
        return this.#change(async () => {
            const created = vtodo.fromPage(todo);
            const id = vtodo.getUid(created);
            await this.#put(calendarId, vtodo.newCalendar(created), id);
            return id;
        });
    }

    /* Stores an object moved from another calendar as it is. */
    add(calendarId, calendar) {
        return this.#change(() => this.#put(calendarId, calendar, vtodo.getUid(vtodo.findTodo(calendar))));
    }

    object(calendarId, uid) {
        return this.#enqueue(async () => (await this.#find(calendarId, uid)).object);
    }

    update(calendarId, uid, todo) {
        return this.#change(async () => {
            const { object } = await this.#find(calendarId, uid);
            const updated = vtodo.replaceTodo(object.calendar, vtodo.fromPage(todo, object.calendar));
            const client = await this.#connect();
            checkResponse(await client.updateCalendarObject({
                calendarObject: { url: object.url, etag: object.etag, data: vtodo.stringify(updated) }
            }), 'Saving the task');
        });
    }

    /* `known` is the state the caller has read; by default, the last one shown. */
    remove(calendarId, uid, known = null) {
        return this.#change(async () => {
            const { url, etag } = known ?? (await this.#find(calendarId, uid)).object;
            const client = await this.#connect();
            checkResponse(await client.deleteCalendarObject({
                calendarObject: { url, etag }
            }), 'Deleting the task');
        });
    }
}

/** Calendar API of timetracker-thunderbird on top of any number of CalDAV accounts. */
export class CalendarService {
    #options;
    #sessions = new Map();
    #owners = new Map(); // calendar id -> session

    constructor({ createClient = createDavClient, answerTimeout = ANSWER_TIMEOUT } = {}) {
        this.#options = { createClient, answerTimeout };
    }

    /** account: { id, name, serverUrl, username, auth: { type: 'basic', password } } */
    setAccounts(accounts) {
        this.#owners.clear();
        this.#sessions = new Map(accounts.map(account =>
            [account.id, { account, session: new Session(account, this.#options) }]));
    }

    /** Checks an account before it is saved. Returns its task calendars. */
    async testAccount(account) {
        return new Session(account, this.#options).calendars();
    }

    /* An account in error must not hide the tasks of the other ones. */
    async #collect(operation) {
        const entries = Array.from(this.#sessions.values());
        const results = await Promise.allSettled(entries.map(({ session }) => operation(session)));
        return {
            values: results.flatMap(result => result.status === 'fulfilled' ? result.value : []),
            errors: results.flatMap((result, i) => result.status === 'rejected' ? [{
                account: entries[i].account.name,
                code: result.reason.code,
                message: result.reason.message
            }] : [])
        };
    }

    async #owner(calendarId) {
        if (!this.#owners.has(calendarId)) await this.queryCalendars();
        const session = this.#owners.get(calendarId);
        if (!session) throw new ServiceError('not-found', `Calendar ${calendarId} not found`);
        return session;
    }

    async queryCalendars() {
        return this.#collect(async session => {
            const calendars = await session.calendars();
            calendars.forEach(({ id }) => this.#owners.set(id, session));
            return calendars;
        });
    }

    async getCalendar(id) {
        const calendars = await (await this.#owner(id)).calendars();
        const calendar = calendars.find(calendar => calendar.id === id);
        if (!calendar) throw new ServiceError('not-found', `Calendar ${id} not found`);
        return calendar;
    }

    async queryItems({ calendarId } = {}) {
        const ids = calendarId === undefined ? null : [calendarId].flat();
        return this.#collect(async session => {
            const items = await session.items(ids);
            // spares asking every account, even one which does not answer, whose calendars these are
            items.forEach(({ calendarId }) => this.#owners.set(calendarId, session));
            return items;
        });
    }

    async getItem(calendarId, id) {
        return (await this.#owner(calendarId)).item(calendarId, id);
    }

    async createItem(calendarId, { item }) {
        return { id: await (await this.#owner(calendarId)).create(calendarId, item) };
    }

    async updateItem(calendarId, id, { item }) {
        await (await this.#owner(calendarId)).update(calendarId, id, item);
    }

    /* The copy comes first: an interruption may duplicate a task, never lose it. */
    async moveItem(fromCalendarId, id, toCalendarId) {
        if (fromCalendarId === toCalendarId) return;
        const from = await this.#owner(fromCalendarId);
        const to = await this.#owner(toCalendarId);
        const object = await from.object(fromCalendarId, id);
        await to.add(toCalendarId, object.calendar);
        await from.remove(fromCalendarId, id, object);
    }

    async removeItem(calendarId, id) {
        await (await this.#owner(calendarId)).remove(calendarId, id);
    }
}
