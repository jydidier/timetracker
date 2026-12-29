/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import writeExcelFile from 'write-excel-file/universal-single-thread';
import { strFromU8, unzipSync } from 'fflate';
import { Todo } from '@timetracker/core/jcal.js';
import { TaskManager } from '@timetracker/core/taskmanager.js';
import { createSheets, getFileName } from '@timetracker/core/workbook.js';

const at = (...parts) => new Date(2027, 0, ...parts);
const utc = (date) => date.toISOString().replace('.000', '');
const vtodo = (properties) => new Todo(['vtodo',
    Object.entries(properties).map(([name, value]) => [name, {}, 'text', value]), []]);
const slice = (uid, parent, start, end, status = 'COMPLETED') => vtodo({
    uid, status, dtstart: utc(start), due: utc(end), 'related-to': parent, 'x-timetracker-type': 'SLICE'
});
const NOW = at(29, 12).getTime();

const load = async (...todos) => {
    const manager = new TaskManager({ getTasks: async () => todos }, { now: () => NOW });
    await manager.refresh();
    return createSheets(manager, key => key, NOW);
};
/* hours for the durations, text of the device's time for the dates */
const read = ({ data }) => data.slice(1).map(row => row.map(cell => {
    if (cell?.type === Number) return Math.round(cell.value * 24 * 1000) / 1000;
    return cell?.type === Date ? cell.value.toISOString().slice(0, 16) : cell?.value;
}));

const TODOS = () => [
    vtodo({ uid: 'a', summary: '=A <b>', description: 'Bad \u0001 character' }),
    vtodo({ uid: 'sub', summary: 'Sub', 'related-to': 'a' }),
    vtodo({ uid: 'z', summary: 'Unused' }),
    slice('s1', 'a', at(27, 23), at(28, 1)),
    slice('s2', 'a', at(29, 9), at(29, 10)),
    slice('s3', 'sub', at(29, 11), at(29, 11, 0, 1), 'IN-PROCESS')
];

test('the report holds the tasks, the days and the periods, in the time of the device', async () => {
    const [tasks, days, periods] = await load(...TODOS());
    assert.deepEqual(read(tasks), [
        ['=A <b>', 2, 4, 4, 4, 4, 3, '2027-01-27T23:00', '2027-01-29T10:00', 'Bad  character'],
        ['=A <b> › Sub', 1, 1, 1, 1, 1, 1, '2027-01-29T11:00', '2027-01-29T12:00', ''],
        ['Unused', 0, 0, 0, 0, 0, 0, undefined, undefined, ''],
        ['allTasks', 2, 4, 4, 4, 4, 4]
    ]);
    assert.deepEqual(read(days), [
        ['2027-01-27T00:00', '=A <b>', 1], ['2027-01-28T00:00', '=A <b>', 1],
        ['2027-01-29T00:00', '=A <b>', 1], ['2027-01-29T00:00', '=A <b> › Sub', 1]
    ]);
    assert.deepEqual(read(periods).at(-1), ['=A <b> › Sub', '2027-01-29T11:00', undefined, 1]);
    assert.equal(getFileName(at(5, 0, 30).getTime()), 'timetracker-2027-01-05.xlsx');
});

test('the Excel file can be written, even without any task', async () => {
    for (const todos of [TODOS(), []]) {
        const file = await writeExcelFile(await load(...todos)).toArrayBuffer();
        const files = unzipSync(new Uint8Array(file));
        const names = strFromU8(files['xl/workbook.xml']).match(/(?<=<sheet [^>]*name=")[^"]+/g);
        assert.deepEqual(names, ['tasksSheet', 'daysSheet', 'periodsSheet']);
    }
});
