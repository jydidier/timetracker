/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Light or dark theme of the system. Loaded by <head>, before anything is drawn. */
{
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const update = () => { document.documentElement.dataset.bsTheme = dark.matches ? 'dark' : 'light'; };
    dark.addEventListener('change', update);
    update();
}
