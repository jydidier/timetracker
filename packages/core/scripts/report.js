/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Time spent today, this week, this month and this year, and dialog with the former periods. */

import { i18n } from '../platform/platform.js';
import { getStart, UNITS } from './periods.js';
import { create, everySecond, formatDuration } from './page.js';

const FORMATS = {
    day: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
    week: { day: 'numeric', month: 'short', year: 'numeric' },
    month: { month: 'long', year: 'numeric' },
    year: { year: 'numeric' }
};

const formatPeriod = (unit, start) => {
    const format = new Intl.DateTimeFormat(i18n.getMessage('languageCode'), FORMATS[unit]);
    if (unit !== 'week') return format.format(start);
    // noon of the last day, whatever the changes of time
    return format.formatRange(start, new Date(start).setHours(6 * 24 + 12));
};

const createRow = (name, className, label, duration) => {
    const row = create(name, className);
    row.append(create('span', 'report-label', label), create('span', 'duration', formatDuration(duration)));
    return row;
};

const createPeriod = (unit, { start, total, tasks }) => {
    const details = create('details', 'report-period');
    details.dataset.start = start;
    const list = create('ul', 'list-unstyled ms-3 mb-2');
    list.append(...tasks.map(({ path, duration }) => createRow('li', 'report-row', path.join(' › '), duration)));
    details.append(createRow('summary', 'report-row', formatPeriod(unit, start), total), list);
    return details;
};

/**
 * Button with the time of the current periods: of a task and its subtasks, or of all the
 * tasks, then with their total, without `uid`. Returns { node, update }.
 */
export const createTimes = (manager, uid, onClick) => {
    const node = create('button', 'btn btn-sm times');
    node.type = 'button';
    node.dataset.action = 'report';
    node.title = i18n.getMessage('reportHeader');
    const add = (label) => {
        const item = create('span', 'times-item');
        const value = create('span', 'duration');
        item.append(create('span', 'text-body-secondary', i18n.getMessage(label)), ' ', value);
        node.append(item, ' ');
        return value;
    };
    const values = UNITS.map(unit => [unit, add(`${unit}Current`)]);
    const total = uid === undefined ? add('totalLabel') : null;
    node.addEventListener('click', onClick);
    const update = (now = Date.now()) => {
        for (const [unit, value] of values) {
            value.textContent = formatDuration(
                manager.getTimeBetween(getStart(unit, now), getStart(unit, now, 1), { uid, now }));
        }
        if (total) total.textContent = formatDuration(manager.getTimeBetween(-Infinity, Infinity, { now }));
    };
    return { node, update };
};

/** Returns a function opening the dialog: for a task and its subtasks, or for all the tasks. */
export const setupReport = (manager) => {
    const modal = document.getElementById('reportModal');
    const list = document.getElementById('reportList');
    const choices = document.getElementById('reportUnits');
    const title = document.getElementById('reportModalLabel');
    let unit = 'day';
    let uid;

    const show = () => {
        title.textContent = [i18n.getMessage('reportHeader'), manager.getTask(uid)?.title ?? i18n.getMessage('allTasks')].join(' – ');
        const opened = new Set(Array.from(list.querySelectorAll('[open]'), ({ dataset }) => dataset.start));
        const periods = manager.getPeriods(unit, { uid }).map(period => createPeriod(unit, period));
        for (const period of periods) period.open = opened.has(period.dataset.start);
        list.replaceChildren(...periods.length > 0 ? periods : [create('p', '', i18n.getMessage('noTime'))]);
        for (const button of choices.children) {
            button.classList.toggle('active', button.dataset.unit === unit);
            button.ariaPressed = String(button.dataset.unit === unit);
        }
    };

    const choose = (chosen) => {
        if (chosen !== unit) list.replaceChildren();
        unit = chosen;
        show();
    };

    for (const name of UNITS) {
        const button = create('button', 'btn btn-sm btn-outline-secondary', i18n.getMessage(`${name}Unit`));
        button.type = 'button';
        button.dataset.unit = name;
        button.addEventListener('click', () => choose(name));
        choices.append(button);
    }

    const open = (task) => {
        if (task?.uid !== uid) list.replaceChildren();
        uid = task?.uid;
        show();
        bootstrap.Modal.getOrCreateInstance(modal).show();
    };

    const all = createTimes(manager, undefined, () => open());
    document.getElementById('summary').append(create('b', '', i18n.getMessage('allTasks')), all.node);

    manager.addEventListener('change', () => {
        all.update();
        if (modal.classList.contains('show')) show();
    });
    everySecond(() => all.update());
    return open;
};
