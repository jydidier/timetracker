/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { REQUEST, RESPONSE } from '../protocol.js';

// longer than the one of the Node.js process (node/index.js)
const TIMEOUT = 60_000;

/**
 * transport: { ready(): Promise, send(event, payload): Promise, on(event, callback) }
 * Returns call(method, ...params).
 */
export const createRpc = (transport, { timeout = TIMEOUT } = {}) => {
    const pending = new Map();

    transport.on(RESPONSE, ({ id, result, error }) => {
        const request = pending.get(id);
        if (!request) return;
        pending.delete(id);
        clearTimeout(request.timer);
        if (error) {
            request.reject(Object.assign(new Error(error.message), { code: error.code }));
        } else {
            request.resolve(result);
        }
    });

    return async (method, ...params) => {
        await transport.ready();
        // random: the Node.js process may still answer a page which was left
        const id = crypto.randomUUID();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(Object.assign(new Error(`No answer to ${method}`), { code: 'network' }));
            }, timeout);
            pending.set(id, { resolve, reject, timer });
            transport.send(REQUEST, { id, method, params }).catch(error => {
                clearTimeout(timer);
                pending.delete(id);
                reject(error);
            });
        });
    };
};
