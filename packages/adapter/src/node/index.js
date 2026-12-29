/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { REQUEST, RESPONSE } from '../protocol.js';
import { ServiceError, toServiceError } from './errors.js';
import { CalendarService, withDeadline } from './service.js';

// shorter than the one of the pages (rpc.js): nothing may go on once they have given up
const TIMEOUT = 45_000;

const METHODS = new Set([
    'setAccounts', 'testAccount', 'queryCalendars', 'getCalendar', 'queryItems',
    'getItem', 'createItem', 'updateItem', 'moveItem', 'removeItem'
]);

/** Answers the requests received on a channel ({ on, post }) with a service. */
export const serve = (channel, service = new CalendarService(), { timeout = TIMEOUT } = {}) => {
    channel.on(REQUEST, async ({ id, method, params }) => {
        try {
            if (!METHODS.has(method)) throw new ServiceError('internal', `Unknown method: ${method}`);
            const result = await withDeadline(timeout, () => service[method](...params));
            channel.post(RESPONSE, { id, result: result ?? null });
        } catch (error) {
            const { code, message } = toServiceError(error);
            channel.post(RESPONSE, { id, error: { code, message } });
        }
    });
};

export { CalendarService };
