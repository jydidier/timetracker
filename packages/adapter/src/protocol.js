/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Names of the events exchanged between the pages and the Node.js process. */
export const REQUEST = 'timetracker-request';   // { id, method, params }
export const RESPONSE = 'timetracker-response'; // { id, result } or { id, error: { code, message } }
