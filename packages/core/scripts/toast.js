/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Messages shown for a few seconds at the bottom of the page. */

export const showMessage = (text) => {
    let container = document.getElementById('platformToasts');
    if (!container) {
        container = document.createElement('div');
        container.id = 'platformToasts';
        container.className = 'toast-container position-fixed bottom-0 start-50 translate-middle-x p-3';
        document.body.append(container);
    }
    // the same error is often met by several requests in a row
    if (Array.from(container.children).some(toast => toast.textContent === text)) return;

    const toast = document.createElement('div');
    toast.className = 'toast text-bg-danger';
    toast.role = 'alert';
    const body = document.createElement('div');
    body.className = 'toast-body';
    body.textContent = text;
    toast.append(body);
    container.append(toast);
    toast.addEventListener('hidden.bs.toast', () => toast.remove());
    bootstrap.Toast.getOrCreateInstance(toast, { delay: 6000 }).show();
};
