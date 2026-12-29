/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Main script of the page: settings, refresh, notices above the list. */

import './i18n.js';

import { CalendarManager } from './calendarmanager.js';
import { setupExcel } from './excel.js';
import { setupLicenses } from './licenses.js';
import { formatDuration } from './page.js';
import { setupReport } from './report.js';
import { setupSettingsDialog } from './settingsdialog.js';
import { setupTaskDialog } from './taskdialog.js';
import { setupTaskList } from './tasklist.js';
import { TaskManager } from './taskmanager.js';
import { setupTimesDialog } from './timesdialog.js';
/* provided by each application, see docs/ARCHITECTURE.md */
import { i18n, notifyError, setupPage, storage } from '../platform/platform.js';

document.documentElement.lang = i18n.getMessage('languageCode');

const KEYS = {
    calendarId: 'timetracker-calendar',
    updateFrequency: 'timetracker-update-frequency',
    isParallel: 'timetracker-parallel'
};

const settings = {
    calendarId: await storage.get(KEYS.calendarId) ?? null,
    updateFrequency: Number(await storage.get(KEYS.updateFrequency) ?? -1),
    isParallel: await storage.get(KEYS.isParallel) ?? false
};

const calendar = new CalendarManager();
const manager = new TaskManager(calendar);
const notice = document.getElementById('notice');
const newTask = document.getElementById('newTask');
let isAvailable = true; // whether the chosen calendar can be used

/* ends the handlers of the buttons: an error is shown, the list shows what is stored */
const attempt = (operation) => operation.catch(notifyError);

const confirmRemoval = ({ uid, title }) => {
    const details = [
        [i18n.getMessage('subtasksLabel'), manager.countSubtasks(uid)],
        [i18n.getMessage('timeLabel'), formatDuration(manager.getElapsedTime(uid))]
    ].map(([label, value]) => `${label} ${value}`);
    return confirm([i18n.getMessage('confirmDeletionMessage'), title, ...details].join('\n'));
};

const openTask = setupTaskDialog(manager);
const openReport = setupReport(manager);
const list = setupTaskList(document.getElementById('taskList'), manager, {
    start: ({ uid }) => attempt(manager.start(uid)),
    stop: ({ uid }) => attempt(manager.stop(uid)),
    edit: (task) => openTask({ task }),
    report: openReport,
    times: setupTimesDialog(manager),
    add: (parent) => openTask({ parent }),
    remove: (task) => { if (confirmRemoval(task)) attempt(manager.remove(task.uid)); }
});

const createNotice = (type, message, label, action) => {
    const node = document.createElement('div');
    node.className = `alert alert-${type} d-flex align-items-center gap-3`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-primary flex-shrink-0';
    button.textContent = i18n.getMessage(label).trim();
    button.addEventListener('click', async () => {
        button.disabled = true;
        await action();
        button.disabled = false;
    });
    const text = document.createElement('span');
    text.className = 'flex-grow-1';
    text.textContent = message;
    node.append(text, button);
    return node;
};

const showNotice = () => {
    const legacy = manager.countLegacy();
    newTask.disabled = !settings.calendarId || !isAvailable;
    if (!settings.calendarId) {
        notice.replaceChildren(createNotice('info', i18n.getMessage('noCalendar'), 'settingsButton', openSettings));
    } else if (!isAvailable) {
        notice.replaceChildren(createNotice('warning', i18n.getMessage('calendarMissing'), 'settingsButton', openSettings));
    } else if (legacy > 0) {
        notice.replaceChildren(createNotice('warning', `${i18n.getMessage('legacySlices')} ${legacy}`, 'convertButton',
            () => attempt(manager.convertLegacy())));
    } else {
        notice.replaceChildren();
    }
};

manager.addEventListener('change', () => {
    list.update();
    showNotice();
});

const load = async () => {
    if (!settings.calendarId) {
        await manager.clear();
        return;
    }
    let failure = null;
    await manager.refresh().catch(error => { failure = error; });
    // an empty list may also mean that the calendar was deleted
    isAvailable = !failure && manager.roots.length > 0 || await calendar.isAvailable();
    if (!isAvailable) await manager.clear();
    else if (failure) throw failure;
};

let isLoading = false;
let loadAgain = false;
const refresh = async () => {
    // a change occurring during a refresh may not be part of it
    loadAgain = true;
    if (isLoading) return;
    isLoading = true;
    try {
        while (loadAgain) {
            loadAgain = false;
            await load();
        }
    } catch (error) {
        notifyError(error);
    } finally {
        isLoading = false;
        showNotice();
    }
};

let progressTimer = null;
const applySettings = () => {
    calendar.setId(settings.calendarId);
    manager.isParallel = settings.isParallel;
    clearInterval(progressTimer);
    if (settings.updateFrequency > 0) {
        progressTimer = setInterval(() => attempt(manager.saveProgress()), settings.updateFrequency);
    }
};

const openSettings = setupSettingsDialog(() => settings, async (changed) => {
    // a timer left in the former calendar would run without being shown
    if (changed.calendarId !== settings.calendarId && manager.hasRunning()) {
        if (!confirm(i18n.getMessage('confirmCalendarChange'))) return false;
        await manager.stopAll();
    }
    for (const [name, key] of Object.entries(KEYS)) await storage.set(key, changed[name]);
    Object.assign(settings, changed);
    applySettings();
    refresh();
});

setupLicenses();
setupExcel(document.getElementById('exportButton'), manager);
newTask.addEventListener('click', () => openTask());
document.getElementById('refreshButton').addEventListener('click', refresh);

await setupPage?.();
applySettings();
calendar.onChanged(refresh);
// the servers do not tell when something changes: look again when the user comes back
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
await refresh();
