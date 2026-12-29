/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CalendarService } from '../src/node/index.js';

const task = (uid, summary) =>
    `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTODO\r\nUID:${uid}\r\nSUMMARY:${summary}\r\nEND:VTODO\r\nEND:VCALENDAR`;

test('only the tasks whose ETag changed are downloaded again', async () => {
    const stored = new Map([['/cal/1.ics', ['"a"', task('1', 'One')]], ['/cal/2.ics', ['"b"', task('2', 'Two')]]]);
    let ctag = 0;
    let requested = [];
    const service = new CalendarService({
        createClient: () => ({
            login: async () => {},
            fetchCalendars: async () => [{ url: 'http://server/cal', ctag: `${++ctag}`, components: ['VTODO'] }],
            calendarQuery: async () => Array.from(stored, ([href, [getetag]]) => ({ href, props: { getetag } })),
            fetchCalendarObjects: async ({ objectUrls }) => {
                requested = objectUrls.map(url => new URL(url).pathname);
                return objectUrls.map(url => {
                    const [etag, data] = stored.get(new URL(url).pathname);
                    return { url, etag, data };
                });
            }
        })
    });
    service.setAccounts([{ id: 'one', name: 'One' }]);
    const refresh = async () => {
        requested = [];
        const { values, errors } = await service.queryItems();
        assert.deepEqual(errors, []);
        const summaries = values.map(({ item }) => item[2][0][1].find(([name]) => name === 'summary')[3]);
        return [summaries.sort(), requested];
    };

    assert.deepEqual(await refresh(), [['One', 'Two'], ['/cal/1.ics', '/cal/2.ics']]);
    assert.deepEqual(await refresh(), [['One', 'Two'], []]);
    stored.set('/cal/2.ics', ['"c"', task('2', 'Changed')]).set('/cal/3.ics', ['"d"', task('3', 'New')]);
    assert.deepEqual(await refresh(), [['Changed', 'New', 'One'], ['/cal/2.ics', '/cal/3.ics']]);
    stored.delete('/cal/1.ics');
    assert.deepEqual(await refresh(), [['Changed', 'New'], []]);
});
