/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Button generating the Excel report. The library is only loaded when it is needed. */

import { i18n, notifyError, saveFile } from '../platform/platform.js';
import { createSheets, getFileName } from './workbook.js';

const LIBRARY = new URL('../vendor/write-excel-file.min.js', import.meta.url);

const loadLibrary = () => new Promise((resolve, reject) => {
    if (globalThis.writeXlsxFile) return resolve(globalThis.writeXlsxFile);
    const script = document.createElement('script');
    script.src = LIBRARY;
    script.addEventListener('load', () => resolve(globalThis.writeXlsxFile));
    script.addEventListener('error', () => {
        script.remove();
        reject(new Error(LIBRARY.pathname));
    });
    document.head.append(script);
});

export const setupExcel = (button, manager) => {
    button.addEventListener('click', async () => {
        button.disabled = true;
        try {
            const write = await loadLibrary();
            const now = Date.now();
            const sheets = createSheets(manager, key => i18n.getMessage(key), now);
            // its workers are refused by the Content-Security-Policy, and useless for such a small file
            const file = await write(sheets, { worker: false }).toBlob();
            await saveFile(getFileName(now), file);
        } catch (error) {
            notifyError(error);
        } finally {
            button.disabled = false;
        }
    });
};
