/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* List of the tasks. What comes from the calendar is only inserted as text. */

import { i18n } from '../platform/platform.js';
import { create, everySecond, formatDuration } from './page.js';
import { getStart } from './periods.js';
import { createTimes } from './report.js';

const createButton = (action, icon, color, label) => {
    const button = create('button', `btn btn-sm btn-outline-${color} ${icon}`);
    button.type = 'button';
    button.dataset.action = action;
    button.title = button.ariaLabel = i18n.getMessage(label);
    return button;
};

/** actions: { start, stop, edit, remove, add, report, times }, each called with a task. */
export const setupTaskList = (container, manager, actions) => {
    let shown = null;
    let durations = new Map(); // identifier -> { total, running, times }
    const unfolded = new Set(); // identifiers of the tasks whose current periods are shown

    const createTask = (task) => {
        const item = document.createElement('li');
        const row = create('div', 'd-flex justify-content-between align-items-start');
        const label = create('div', 'task-item');
        label.append(create('b', 'd-block', task.title));
        // each time stays on one line, with what comes before it
        const total = create('span', 'duration');
        const totalPart = create('span', 'd-inline-block text-nowrap');
        let running = null;
        if (manager.isRunning(task.uid)) {
            running = create('span', 'duration running');
            const runningPart = create('span', 'd-inline-block text-nowrap me-3');
            runningPart.append(create('span', 'bi-stopwatch-fill text-danger me-1'), running);
            label.append(runningPart);
            totalPart.append(create('span', 'text-body-secondary me-1', i18n.getMessage('totalLabel')));
        }
        totalPart.append(total);
        const times = createTimes(manager, task.uid, () => actions.report(manager.getTask(task.uid) ?? task));
        const correct = createButton('times', 'bi-clock-history', 'secondary', 'timesButton');
        correct.append(` ${i18n.getMessage('timesButton')}`);
        correct.addEventListener('click', () => actions.times(manager.getTask(task.uid) ?? task));
        const details = create('div', '');
        details.append(times.node, correct);
        label.append(totalPart, details);
        durations.set(task.uid, { total, running, times });

        const info = createButton('info', 'bi-info-lg', 'primary', 'infoButton');
        const showTimes = () => {
            details.hidden = times.node.hidden = !unfolded.has(task.uid);
            info.ariaExpanded = String(!times.node.hidden);
            info.classList.toggle('active', !times.node.hidden);
        };
        const toggleTimes = () => {
            if (!unfolded.delete(task.uid)) unfolded.add(task.uid);
            times.update();
            showTimes();
        };
        showTimes();

        const buttons = create('div', 'd-flex gap-1 flex-shrink-0');
        buttons.append(
            manager.isRunning(task.uid)
                ? createButton('stop', 'bi-stop-fill', 'danger', 'stopButton')
                : createButton('start', 'bi-play-fill', 'success', 'startButton'),
            info,
            createButton('edit', 'bi-pencil-fill', 'primary', 'editTaskHeader'),
            createButton('remove', 'bi-trash3-fill', 'primary', 'deleteTaskButton'),
            createButton('add', 'bi-plus-lg', 'primary', 'addSubtaskHeader')
        );
        buttons.addEventListener('click', ({ target }) => {
            const action = target.closest('button')?.dataset.action;
            // the description may have changed since the row was made
            if (action === 'info') toggleTimes();
            else if (action) actions[action](manager.getTask(task.uid) ?? task);
        });
        row.append(label, buttons);
        item.append(row);
        item.dataset.uid = task.uid;
        if (task.children.length > 0) item.append(createList(task.children));
        return item;
    };

    const createList = (tasks) => {
        const list = create('ul', 'task-list');
        list.append(...tasks.map(createTask));
        return list;
    };

    let day = null;
    const updateDurations = (isChanged) => {
        const now = Date.now();
        // the other tasks only change with the day
        const isNewDay = day !== getStart('day', now);
        day = getStart('day', now);
        for (const [uid, { total, running, times }] of durations) {
            if (isChanged || isNewDay || manager.hasRunning(uid)) {
                total.textContent = formatDuration(manager.getElapsedTime(uid, now));
                if (!times.node.hidden) times.update(now);
            }
            if (running) running.textContent = formatDuration(manager.getRunningTime(uid, now));
        }
    };

    const describe = ({ uid, title, children }) => [uid, title, manager.isRunning(uid), children.map(describe)];

    const findButton = (uid, action) => Array.from(container.querySelectorAll('button')).find(button =>
        button.closest('li').dataset.uid === uid && button.dataset.action === action);

    const update = () => {
        const state = JSON.stringify(manager.roots.map(describe));
        if (state !== shown) {
            shown = state;
            // start and stop take the place of each other: the keyboard stays there
            const { action } = container.contains(document.activeElement) ? document.activeElement.dataset : {};
            const uid = action && document.activeElement.closest('li').dataset.uid;
            durations = new Map();
            container.replaceChildren(createList(manager.roots));
            if (action) {
                (findButton(uid, action) ?? findButton(uid, action === 'start' ? 'stop' : 'start'))?.focus();
            }
        }
        updateDurations(true);
    };

    everySecond(() => updateDurations(false));
    return { update };
};
