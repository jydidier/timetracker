/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

const DEFAULT_LOCALE = 'en';

const load = async (baseUrl, locale) => {
    try {
        const response = await fetch(new URL(`${locale}/messages.json`, baseUrl));
        return response.ok ? await response.json() : {};
    } catch {
        return {};
    }
};

/** Equivalent of browser.i18n, reading the same _locales folder. */
export const createI18n = async (baseUrl, language = navigator.language) => {
    const locale = language.split('-')[0];
    const [fallback, messages] = await Promise.all([
        load(baseUrl, DEFAULT_LOCALE),
        locale === DEFAULT_LOCALE ? {} : load(baseUrl, locale)
    ]);
    return {
        getMessage: (key) => (messages[key] ?? fallback[key])?.message ?? ''
    };
};
