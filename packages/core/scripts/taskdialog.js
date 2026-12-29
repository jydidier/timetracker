/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Dialog to create or edit a task. */

import { i18n, notifyError } from '../platform/platform.js';
import { showMessage } from './toast.js';

/** Returns open({ task, parent }): the task to edit, or the parent of a new one, if any. */
export const setupTaskDialog = (manager) => {
    const modal = document.getElementById('taskModal');
    const header = document.getElementById('taskModalLabel');
    const title = document.getElementById('taskTitle');
    const description = document.getElementById('taskDescription');
    const save = document.getElementById('saveTask');
    let edited = null; // { task, parent, before }

    const read = () => ({ title: title.value.trim(), description: description.value });

    const open = ({ task = null, parent = null } = {}) => {
        header.textContent = i18n.getMessage(task ? 'editTaskHeader' : parent ? 'addSubtaskHeader' : 'taskModalHeader')
            + (parent ? ` (${parent.title})` : '');
        title.value = task?.title ?? '';
        description.value = task?.description ?? '';
        edited = { task, parent, before: { title: task?.title ?? '', description: task?.description ?? '' } };
        bootstrap.Modal.getOrCreateInstance(modal).show();
    };

    const store = async ({ task, parent, before }) => {
        if (!task) {
            await manager.create({ ...read(), parent: parent?.uid });
            return true;
        }
        const result = await manager.edit(task.uid, before, read(),
            () => confirm(i18n.getMessage('confirmOverwrite')));
        if (result === 'missing') showMessage(i18n.getMessage('taskMissing'));
        return result !== 'refused';
    };

    modal.addEventListener('shown.bs.modal', () => title.focus());
    // spaces are not a title
    title.addEventListener('change', () => { title.value = title.value.trim(); });

    // the browser checks the required fields before this event
    document.getElementById('taskForm').addEventListener('submit', async (event) => {
        event.preventDefault();
        if (save.disabled || !title.value.trim()) return;
        save.disabled = true;
        try {
            if (await store(edited)) bootstrap.Modal.getInstance(modal).hide();
        } catch (error) {
            notifyError(error); // the dialog keeps what was typed
        } finally {
            save.disabled = false;
        }
    });

    return open;
};
