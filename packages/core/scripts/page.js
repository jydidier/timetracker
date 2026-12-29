/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* What the parts of the page share. */

const pad = (value) => String(value).padStart(2, '0');

/** Milliseconds as hh:mm:ss. */
export const formatDuration = (duration) => {
    const seconds = Math.floor(duration / 1000);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':');
};

/** Element with a text, never read as HTML. */
export const create = (name, className, content = '') => {
    const node = document.createElement(name);
    node.className = className;
    node.textContent = content;
    return node;
};

/** Calls now, then each time the seconds of the clock change, as the slices are stored in whole seconds. */
export const everySecond = (callback) => {
    const tick = () => {
        callback();
        setTimeout(tick, 1000 - Date.now() % 1000);
    };
    tick();
    // the timers are slowed down, or stopped, while the page is hidden
    document.addEventListener('visibilitychange', () => { if (!document.hidden) callback(); });
};
