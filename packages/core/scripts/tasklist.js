/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* List of the tasks. What comes from the calendar is only inserted as text. */

import { i18n } from '../platform/platform.js';

const pad = (value) => String(value).padStart(2, '0');

/** Milliseconds as hh:mm:ss. */
export const formatDuration = (duration) => {
    const seconds = Math.floor(duration / 1000);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':');
};

const create = (name, className, content = '') => {
    const node = document.createElement(name);
    node.className = className;
    node.textContent = content;
    return node;
};

const createButton = (action, icon, color, label) => {
    const button = create('button', `btn btn-sm btn-outline-${color} ${icon}`);
    button.type = 'button';
    button.dataset.action = action;
    button.title = button.ariaLabel = i18n.getMessage(label);
    return button;
};

/** actions: { start, stop, edit, remove, add }, each called with a task. */
export const setupTaskList = (container, manager, actions) => {
    let shown = null;
    let durations = new Map(); // identifier -> { total, running }, elements

    const createTask = (task) => {
        const item = document.createElement('li');
        const row = create('div', 'd-flex justify-content-between align-items-start');
        const label = create('div', 'task-item');
        label.append(create('b', 'd-block', task.title));
        const total = create('span', 'duration');
        let running = null;
        if (manager.isRunning(task.uid)) {
            running = create('span', 'duration running');
            label.append(
                create('span', 'bi-stopwatch-fill text-danger me-1'), running,
                create('span', 'text-body-secondary ms-3 me-1', i18n.getMessage('totalLabel'))
            );
        }
        label.append(total);
        durations.set(task.uid, { total, running });

        const buttons = create('div', 'd-flex gap-1 flex-shrink-0');
        buttons.append(
            manager.isRunning(task.uid)
                ? createButton('stop', 'bi-stop-fill', 'danger', 'stopButton')
                : createButton('start', 'bi-play-fill', 'success', 'startButton'),
            createButton('edit', 'bi-pencil-fill', 'primary', 'editTaskHeader'),
            createButton('remove', 'bi-trash3-fill', 'primary', 'deleteTaskButton'),
            createButton('add', 'bi-plus-lg', 'primary', 'addSubtaskHeader')
        );
        buttons.addEventListener('click', ({ target }) => {
            const action = target.closest('button')?.dataset.action;
            // the description may have changed since the row was made
            if (action) actions[action](manager.getTask(task.uid) ?? task);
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

    const updateDurations = () => {
        const now = Date.now();
        for (const [uid, { total, running }] of durations) {
            total.textContent = formatDuration(manager.getElapsedTime(uid, now));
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
        updateDurations();
    };

    // the slices are stored in whole seconds: the durations change with the seconds of the clock
    const tick = () => {
        updateDurations();
        setTimeout(tick, 1000 - Date.now() % 1000);
    };
    tick();
    // the timers are slowed down, or stopped, while the page is hidden
    document.addEventListener('visibilitychange', () => { if (!document.hidden) updateDurations(); });
    return { update };
};
