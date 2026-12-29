/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Dialog of the settings: { calendarId, updateFrequency, isParallel }. */

import { calendars, i18n, notifyError } from '../platform/platform.js';

/** onSave(settings) returns false to keep the dialog open. */
export const setupSettingsDialog = (getSettings, onSave) => {
    const modal = document.getElementById('settingsModal');
    const list = document.getElementById('calendarList');
    const onlyTasks = document.getElementById('calendarCapability');
    const frequency = document.getElementById('updateFrequency');
    const parallel = document.getElementById('parallelTimers');
    const save = document.getElementById('saveSettings');
    let chosen = null;

    const createChoice = ({ id, name, color, readOnly }, index) => {
        const choice = document.createElement('div');
        choice.className = 'form-check';
        const input = document.createElement('input');
        Object.assign(input, {
            type: 'radio', name: 'calendar', className: 'form-check-input', id: `calendar-${index}`,
            value: id, checked: id === chosen, disabled: Boolean(readOnly)
        });
        input.addEventListener('change', () => { chosen = id; });
        const label = document.createElement('label');
        label.className = 'form-check-label';
        label.htmlFor = input.id;
        const icon = document.createElement('i');
        icon.className = 'bi-circle-fill';
        icon.style.color = color;
        label.append(icon, ` ${name}`, readOnly ? ` (${i18n.getMessage('readOnly')})` : '');
        choice.append(input, label);
        return choice;
    };

    let request = 0;
    const showCalendars = async () => {
        const current = ++request;
        try {
            const found = await calendars.query(onlyTasks.checked ? { tasksSupported: true } : {});
            if (current !== request) return; // the switch was used meanwhile
            list.replaceChildren(...found.sort((a, b) => a.name.localeCompare(b.name)).map(createChoice));
        } catch (error) {
            notifyError(error);
        }
    };

    onlyTasks.addEventListener('change', showCalendars);

    modal.addEventListener('show.bs.modal', () => {
        const settings = getSettings();
        chosen = settings.calendarId;
        frequency.value = String(settings.updateFrequency);
        if (!frequency.value) frequency.value = '-1';
        parallel.checked = settings.isParallel;
        showCalendars();
    });

    document.getElementById('settingsForm').addEventListener('submit', async (event) => {
        event.preventDefault();
        if (save.disabled) return;
        save.disabled = true;
        try {
            const isSaved = await onSave({
                calendarId: chosen, updateFrequency: Number(frequency.value), isParallel: parallel.checked
            });
            if (isSaved !== false) bootstrap.Modal.getInstance(modal).hide();
        } catch (error) {
            notifyError(error);
        } finally {
            save.disabled = false;
        }
    });

    return () => bootstrap.Modal.getOrCreateInstance(modal).show();
};
