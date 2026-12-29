/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Link with the Node.js process and accounts, shared by all the pages. */
import { Nodejs } from '@capawesome/capacitor-nodejs';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { createI18n, createRpc } from '@timetracker/adapter/client';

const ACCOUNTS_KEY = 'accounts';
const START_TIMEOUT = 30_000;

let started = null;

/* The process outlives the pages: it may be ready before they are loaded. */
const waitForNode = () => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Node.js did not start')), START_TIMEOUT);
    const done = () => { clearTimeout(timer); resolve(); };
    Nodejs.addListener('ready', done)
        .then(() => Nodejs.isReady())
        .then(({ ready }) => { if (ready) done(); })
        .catch(reject);
});

export const call = createRpc({
    ready: () => started ??= waitForNode().catch(error => { started = null; throw error; }),
    send: (eventName, payload) => Nodejs.send({ eventName, args: [payload] }),
    on: (eventName, callback) => Nodejs.addListener('message', event => {
        if (event.eventName === eventName) callback(event.args[0]);
    })
});

/**
 * The passwords are encrypted with a key held by the Android Keystore. Fails
 * with the code "accounts" when they cannot be read, for a while or, e.g. for
 * data copied to another device without its key, for good.
 */
export const loadAccounts = async () => {
    try {
        return (await SecureStorage.get(ACCOUNTS_KEY)) ?? [];
    } catch (cause) {
        throw Object.assign(new Error('Unreadable accounts', { cause }), { code: 'accounts' });
    }
};
export const saveAccounts = (accounts) => SecureStorage.set(ACCOUNTS_KEY, accounts);

export const i18n = await createI18n(new URL('../_locales/', location.href));

const ERROR_MESSAGES = {
    accounts: 'errorAccounts',
    auth: 'errorAuth',
    conflict: 'errorConflict',
    network: 'errorNetwork',
    'not-found': 'errorNotFound'
};

export const describeError = (error) => {
    const key = ERROR_MESSAGES[error?.code];
    return key ? i18n.getMessage(key) : `${i18n.getMessage('errorOther')} ${error?.message ?? error}`;
};
