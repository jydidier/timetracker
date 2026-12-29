/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { CalendarService, withDeadline } from '../src/node/service.js';

const TASK = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTODO\r\nUID:t1\r\nSUMMARY:One\r\nEND:VTODO\r\nEND:VCALENDAR';
const answer = (href, props) => `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`;

/* Minimal server; isStuck(method) tells which requests never get an answer. */
const start = async (t, isStuck = () => false) => {
    const state = { isStuck, received: [], aborted: 0 };
    const server = createServer((request, response) => {
        const { method, url } = request;
        state.received.push(method);
        request.resume();
        if (state.isStuck(method)) {
            response.on('close', () => { state.aborted++; });
            return;
        }
        if (method === 'PUT') return response.writeHead(201).end();
        if (url.startsWith('/.well-known')) return response.writeHead(404).end();
        const props = method === 'REPORT'
            ? `<d:getetag>"1"</d:getetag><c:calendar-data>${TASK}</c:calendar-data>`
            : `<d:current-user-principal><d:href>/</d:href></d:current-user-principal>
               <c:calendar-home-set><d:href>/</d:href></c:calendar-home-set><d:displayname>Tasks</d:displayname>
               <d:resourcetype><d:collection/><c:calendar/></d:resourcetype>
               <c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>`;
        response.writeHead(207, { 'content-type': 'application/xml' });
        response.end(answer(method === 'REPORT' ? '/cal/t1.ics' : '/cal/', props));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => { server.closeAllConnections(); server.close(); });
    state.url = `http://127.0.0.1:${server.address().port}/`;
    return state;
};

const account = (id, serverUrl) =>
    ({ id, name: id, serverUrl, username: 'u', auth: { type: 'basic', password: 'p' } });

for (const stuck of ['PROPFIND', 'REPORT']) {
    test(`a server which does not answer ${stuck} is given up, without hiding the others`, async (t) => {
        const good = await start(t);
        const bad = await start(t, method => method === stuck);
        const service = new CalendarService({ answerTimeout: 200 });
        service.setAccounts([account('good', good.url), account('bad', bad.url)]);
        const since = Date.now();
        const { values, errors } = await service.queryItems();
        assert.deepEqual(values.map(({ id }) => id), ['t1']);
        assert.deepEqual(errors.map(({ account, code }) => [account, code]), [['bad', 'network']]);

        // the owner of a shown task is known without asking the other server again
        const requests = bad.received.length;
        await service.getCalendar(values[0].calendarId);
        assert.equal(bad.received.length, requests);
        assert.ok(Date.now() - since < 1500);

        bad.isStuck = () => false;
        assert.equal((await service.queryItems()).errors.length, 0);
    });
}

test('an operation which waited for too long is never sent', { timeout: 5000 }, async (t) => {
    const server = await start(t);
    const service = new CalendarService({ answerTimeout: 5000 });
    service.setAccounts([account('one', server.url)]);
    const [{ id }] = (await service.queryCalendars()).values;

    server.isStuck = method => method === 'PROPFIND';
    const refresh = withDeadline(400, () => service.queryItems());
    const item = ['vtodo', [['summary', {}, 'text', 'New']], []];
    await assert.rejects(withDeadline(200, () => service.createItem(id, { item })), { code: 'network' });
    assert.equal((await refresh).errors[0].code, 'network');
    while (server.aborted === 0) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(server.received.includes('PUT'), false);

    server.isStuck = () => false;
    await withDeadline(2000, () => service.createItem(id, { item }));
    assert.equal(server.received.includes('PUT'), true);
});
