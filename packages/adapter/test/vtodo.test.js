import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Component, Todo } from '@timetracker/core/jcal.js';
import * as vtodo from '../src/node/vtodo.js';

const stored = vtodo.parse(`BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//test//EN
BEGIN:VTIMEZONE
TZID:Europe/Paris
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE
BEGIN:VTODO
UID:task-1
SUMMARY:Main
CATEGORIES:home,work
DTSTART;VALUE=DATE:20261001
DUE;TZID=Europe/Paris:20261006T100000
RRULE:FREQ=WEEKLY
X-OTHER-APP:kept
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER:-PT15M
END:VALARM
END:VTODO
BEGIN:VTODO
UID:task-1
RECURRENCE-ID;TZID=Europe/Paris:20261013T100000
SUMMARY:Modified occurrence
END:VTODO
END:VCALENDAR`.replaceAll('\n', '\r\n'));

const asTodo = (item) => new Component(item).first('vtodo');
const save = (todo) => vtodo.stringify(vtodo.replaceTodo(stored, vtodo.fromPage(todo.data, stored)));

test('pages get the main task, every category and UTC dates', () => {
    const todo = asTodo(vtodo.toItem(stored));
    assert.equal(todo.summary, 'Main');
    assert.deepEqual(todo.categories, ['home', 'work']);
    assert.equal(todo.due, '2026-10-06T08:00:00Z');
    assert.equal(todo.dtstart, '2026-10-01');
});

test('an unrelated change keeps time zones, alarms, recurrence and unknown properties', () => {
    const todo = asTodo(vtodo.toItem(stored));
    todo.summary = 'Renamed';
    const text = save(todo);
    for (const expected of [
        'SUMMARY:Renamed', 'DUE;TZID=Europe/Paris:20261006T100000', 'DTSTART;VALUE=DATE:20261001',
        'RRULE:FREQ=WEEKLY', 'X-OTHER-APP:kept', 'BEGIN:VALARM', 'SUMMARY:Modified occurrence',
        'CATEGORIES:home', 'CATEGORIES:work', 'SEQUENCE:1'
    ]) assert.ok(text.includes(expected), `${expected} missing in\n${text}`);
});

test('an edited date is stored in UTC, whatever its former type', () => {
    const todo = asTodo(vtodo.toItem(stored));
    todo.due = new Date('2026-10-07T09:30:00Z').toISOString();
    todo.dtstart = new Date('2026-10-02T09:30:00Z').toISOString();
    const text = save(todo);
    assert.match(text, /^DUE:20261007T093000Z\r?$/m);
    assert.match(text, /^DTSTART:20261002T093000Z\r?$/m);
});

test('empty links and categories are dropped, categories are plain text', () => {
    const todo = new Todo();
    todo.summary = 'New';
    todo.categories = ['', 'one'];
    todo.relatedTo = '';
    todo.xIcanbanParent = '';
    const text = vtodo.stringify(vtodo.newCalendar(vtodo.fromPage(todo.data)));
    assert.match(text, /^CATEGORIES:one\r?$/m);
    assert.doesNotMatch(text, /RELATED-TO|X-ICANBAN-PARENT|SEQUENCE/);
    assert.match(text, /^UID:.+/m);
});

test('the completion date follows the status', () => {
    const todo = asTodo(vtodo.toItem(stored));
    todo.status = 'COMPLETED';
    const completed = vtodo.fromPage(todo.data, stored);
    assert.ok(completed[1].some(([name]) => name === 'completed'));
    completed[1].find(([name]) => name === 'status')[3] = 'IN-PROCESS';
    assert.ok(!vtodo.fromPage(completed, stored)[1].some(([name]) => name === 'completed'));
});
