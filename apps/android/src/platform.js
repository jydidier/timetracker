/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Platform of the core pages, see docs/ARCHITECTURE.md */
import { registerPlugin } from '@capacitor/core';
import { createCalendarApi } from '@timetracker/adapter/client';
import { showMessage } from '@timetracker/core/toast.js';
import { call, describeError, i18n, loadAccounts } from './backend.js';

export const notifyError = (error) => {
    console.error(error?.message ?? error);
    showMessage(describeError(error));
};

window.addEventListener('unhandledrejection', ({ reason }) => notifyError(reason));

let setupError = null;

/* Stays on the board: missing tasks must not look like finished ones. */
const showMissing = (errors) => {
    const status = document.getElementById('platformStatus');
    if (setupError) errors = [setupError, ...errors];
    if (errors.length === 0) {
        status.replaceChildren();
        return;
    }
    const alert = document.createElement('div');
    alert.className = 'alert alert-warning py-2 mb-2';
    const title = document.createElement('b');
    title.textContent = i18n.getMessage('missingTasks');
    alert.append(title, ...errors.map(error => {
        const line = document.createElement('div');
        line.textContent = (error.account ? `${error.account}: ` : '') + describeError(error);
        return line;
    }));
    status.replaceChildren(alert);
};

export const { calendars, items } = createCalendarApi(call, { onQueried: showMissing });

export const storage = {
    get: async (key) => JSON.parse(localStorage.getItem(key)) ?? undefined,
    set: async (key, value) => localStorage.setItem(key, JSON.stringify(value))
};

/* in android/app/src/main/java: the web view cannot download what a page generates */
const FileSaver = registerPlugin('FileSaver');

export const saveFile = async (name, file) => {
    const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener('load', () => resolve(reader.result));
        reader.addEventListener('error', () => reject(reader.error));
        reader.readAsDataURL(file);
    });
    await FileSaver.save({ name, type: file.type, data: url.slice(url.indexOf(',') + 1) });
};

export { i18n };

export const setupPage = async () => {
    const link = document.createElement('a');
    link.className = 'btn btn-outline-secondary';
    link.href = '../accounts/accounts.html';
    const icon = document.createElement('i');
    icon.className = 'bi-person-fill-gear';
    link.append(icon, ' ', i18n.getMessage('accountsButton'));
    document.getElementById('platformActions').append(link);

    try {
        const accounts = await loadAccounts();
        if (accounts.length === 0) {
            location.assign(link.href);
            return;
        }
        await call('setAccounts', accounts);
    } catch (error) {
        setupError = error;
        notifyError(error);
    }
};
