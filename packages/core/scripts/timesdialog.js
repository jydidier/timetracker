/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Dialog with the periods of work of a task, to add, correct or delete them. */

import { i18n, notifyError } from '../platform/platform.js';
import { create, formatDuration } from './page.js';

const PAGE = 50; // periods shown at once

/* what an input of type datetime-local expects, in the time of the device */
const toInput = (time) => Number.isFinite(time)
    ? new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 19) : '';

/* An unchanged value keeps its time: when the clocks go back, a text has two of them. */
const readInput = (input, before) => input.value === toInput(before) ? before : new Date(input.value).getTime();

/** Returns a function opening the dialog for a task. */
export const setupTimesDialog = (manager) => {
    const modal = document.getElementById('timesModal');
    const title = document.getElementById('timesModalLabel');
    const add = document.getElementById('addTime');
    const list = document.getElementById('timeList');
    const form = document.getElementById('timeForm');
    const start = document.getElementById('timeStart');
    const end = document.getElementById('timeEnd');
    const endHelp = document.getElementById('timeEndHelp');
    const problem = document.getElementById('timeError');
    const save = document.getElementById('saveTime');
    const format = new Intl.DateTimeFormat(i18n.getMessage('languageCode'), { dateStyle: 'medium', timeStyle: 'medium' });
    let uid;
    let edited = null; // period being corrected, null for a new one
    let shown = PAGE;

    const describe = ({ start, end, isRunning }) => [
        Number.isFinite(start) ? format.format(start) : i18n.getMessage('unknownStart'),
        isRunning ? i18n.getMessage('stillRunning') : Number.isFinite(end) ? format.format(end) : '?'
    ].join(' – ');

    const showProblem = (key) => { problem.textContent = key ? i18n.getMessage(key) : ''; };

    const closeForm = () => {
        form.hidden = true;
        add.hidden = false;
        showProblem();
    };

    const openForm = (period) => {
        edited = period;
        start.value = toInput(period?.start);
        end.value = period?.isRunning ? '' : toInput(period?.end);
        end.required = !period?.isRunning;
        endHelp.hidden = !period?.isRunning;
        form.hidden = false;
        add.hidden = true;
        showProblem();
        form.scrollIntoView({ block: 'nearest' });
        start.focus();
    };

    const change = async (before, after) => {
        const result = await manager.changeTime(uid, before, after);
        if (result === 'missing') notifyError(new Error(i18n.getMessage('timeMissing')));
        return result;
    };

    const createButton = (icon, label, action) => {
        const button = create('button', `btn btn-sm btn-outline-primary ${icon}`);
        button.type = 'button';
        button.title = button.ariaLabel = i18n.getMessage(label);
        button.addEventListener('click', action);
        return button;
    };

    const createRow = (period) => {
        const row = create('li', 'report-row align-items-center report-period');
        const isKnown = Number.isFinite(period.start) && Number.isFinite(period.end);
        const buttons = create('span', 'd-flex gap-1 flex-shrink-0 align-items-center');
        buttons.append(create('span', 'duration me-2', isKnown ? formatDuration(period.end - period.start) : '?'));
        // the former slices have to be converted first
        if (!period.isLegacy) {
            buttons.append(
                createButton('bi-pencil-fill', 'editTime', () => openForm(period)),
                createButton('bi-trash3-fill', 'deleteTime', async ({ target }) => {
                    if (!confirm([i18n.getMessage('confirmTimeDeletion'), describe(period)].join('\n'))) return;
                    target.disabled = true;
                    await change(period, null).catch(notifyError);
                    target.disabled = false;
                })
            );
        }
        row.append(create('span', 'report-label', describe(period)), buttons);
        return row;
    };

    const show = () => {
        title.textContent = [i18n.getMessage('timesHeader'), manager.getTask(uid)?.title ?? ''].join(' – ');
        const times = manager.getTimes(uid);
        const rows = times.slice(0, shown).map(createRow);
        if (times.length > shown) {
            const more = create('button', 'btn btn-sm btn-outline-secondary mt-2', i18n.getMessage('showMore'));
            more.type = 'button';
            more.addEventListener('click', () => { shown += PAGE; show(); });
            const item = create('li', '');
            item.append(more);
            rows.push(item);
        }
        list.replaceChildren(...rows.length > 0 ? rows : [create('li', '', i18n.getMessage('noTime'))]);
    };

    add.addEventListener('click', () => openForm(null));
    document.getElementById('cancelTime').addEventListener('click', closeForm);

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (save.disabled) return;
        const after = {
            start: readInput(start, edited?.start),
            end: end.value ? readInput(end, edited?.isRunning ? undefined : edited?.end) : null
        };
        const now = Date.now();
        if (after.start > now || after.end > now) return showProblem('timeInFuture');
        if (after.end !== null && after.end <= after.start) return showProblem('timeOrder');
        if (manager.isOverlapping(uid, edited, after) && !confirm(i18n.getMessage('confirmOverlap'))) return;
        save.disabled = true;
        try {
            await change(edited, after);
            closeForm();
        } catch (error) {
            notifyError(error); // the form stays open, to try again
        } finally {
            save.disabled = false;
        }
    });

    manager.addEventListener('change', () => { if (modal.classList.contains('show')) show(); });

    return (task) => {
        uid = task.uid;
        shown = PAGE;
        closeForm();
        show();
        bootstrap.Modal.getOrCreateInstance(modal).show();
    };
};
