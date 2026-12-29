/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Dialog showing the licenses distributed with the application. */

import { notifyError } from '../platform/platform.js';

const base = new URL('../', import.meta.url);

const load = async (path) => {
    const response = await fetch(new URL(path, base));
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response;
};

/* some are long: each text is only read when it is unfolded */
const createLicense = (path) => {
    const details = document.createElement('details');
    details.className = 'mb-2';
    const summary = document.createElement('summary');
    summary.textContent = path;
    const text = document.createElement('pre');
    text.className = 'license-text';
    details.append(summary, text);
    details.addEventListener('toggle', async () => {
        if (!details.open || text.textContent) return;
        try {
            text.textContent = await (await load(path)).text();
        } catch (error) {
            notifyError(error);
        }
    });
    return details;
};

export const setupLicenses = () => {
    const list = document.getElementById('licenseList');
    document.getElementById('licensesModal').addEventListener('show.bs.modal', async () => {
        if (list.childElementCount > 0) return;
        try {
            // list written by scripts/lib.js, as it depends on the application
            const paths = await (await load('licenses.json')).json();
            list.replaceChildren(...paths.map(createLicense));
        } catch (error) {
            notifyError(error);
        }
    });
};
