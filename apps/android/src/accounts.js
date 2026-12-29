/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { call, describeError, i18n, loadAccounts, saveAccounts } from './backend.js';

const element = (id) => document.getElementById(id);
const form = element('accountForm');
const status = element('accountStatus');
const submit = element('accountSave');

document.documentElement.lang = i18n.getMessage('languageCode');
document.querySelectorAll('[data-i18n]').forEach(node => node.append(i18n.getMessage(node.dataset.i18n)));

let unreadable = null; // error met when reading the accounts already stored
let accounts = await loadAccounts().catch(error => {
    console.error(error.cause);
    unreadable = error;
    return [];
});
let edited = null; // account shown in the form, null for a new one

const showStatus = (text, type) => {
    status.hidden = !text;
    status.className = `alert alert-${type}`;
    status.textContent = text;
};

const edit = (account) => {
    edited = account;
    form.reset();
    element('accountFormTitle').textContent = i18n.getMessage(account ? 'editAccount' : 'newAccount');
    element('accountName').value = account?.name ?? '';
    element('accountUrl').value = account?.serverUrl ?? '';
    element('accountUser').value = account?.username ?? '';
    // the stored password is not shown: an empty field keeps it
    element('accountPassword').required = !account;
    element('accountPassword').placeholder = account ? '••••••••' : '';
    element('accountCancel').hidden = !account;
    showStatus('', 'info');
};

const button = (icon, label, action) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = `btn btn-outline-secondary ${icon}`;
    node.ariaLabel = label;
    node.addEventListener('click', action);
    return node;
};

const showAccounts = () => {
    element('accountList').replaceChildren(...accounts.map(account => {
        const item = document.createElement('li');
        item.className = 'list-group-item d-flex align-items-center gap-2';
        const text = document.createElement('div');
        text.className = 'flex-grow-1 text-break';
        const name = document.createElement('b');
        name.textContent = account.name;
        const details = document.createElement('small');
        details.className = 'd-block text-body-secondary';
        details.textContent = `${account.username} — ${account.serverUrl}`;
        text.append(name, details);
        item.append(
            text,
            button('bi-pencil-fill', i18n.getMessage('editAccount'), () => edit(account)),
            button('bi-trash3-fill', i18n.getMessage('deleteAccount'), async () => {
                if (!confirm(i18n.getMessage('confirmAccountDeletion'))) return;
                await store(accounts.filter(other => other !== account));
                edit(null);
            })
        );
        return item;
    }));
    element('backToBoard').hidden = accounts.length === 0;
};

const store = async (changed) => {
    await saveAccounts(changed);
    accounts = changed;
    unreadable = null;
    showAccounts();
};

const readUrl = () => {
    const text = element('accountUrl').value.trim();
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    if (!['https:', 'http:'].includes(url.protocol)) throw new TypeError(url.protocol);
    return url;
};

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    let url;
    try {
        url = readUrl();
    } catch {
        showStatus(i18n.getMessage('errorUrl'), 'danger');
        return;
    }
    if (unreadable && !confirm(i18n.getMessage('confirmReplaceAccounts'))) return;
    if (url.protocol === 'http:' && !confirm(i18n.getMessage('confirmHttp'))) return;

    const account = {
        id: edited?.id ?? crypto.randomUUID(),
        name: element('accountName').value.trim() || url.hostname,
        serverUrl: url.href,
        username: element('accountUser').value.trim(),
        auth: { type: 'basic', password: element('accountPassword').value || edited?.auth.password }
    };

    submit.disabled = true;
    showStatus(i18n.getMessage('checkingAccount'), 'info');
    try {
        const calendars = await call('testAccount', account);
        await store(edited
            ? accounts.map(other => other === edited ? account : other)
            : [...accounts, account]);
        edit(null);
        if (calendars.length > 0) {
            showStatus(`${i18n.getMessage('accountSaved')} ${calendars.map(({ name }) => name).join(', ')}`, 'success');
        } else {
            showStatus(i18n.getMessage('accountWithoutTasks'), 'warning');
        }
    } catch (error) {
        showStatus(describeError(error), 'danger');
    } finally {
        submit.disabled = false;
    }
});

element('accountCancel').addEventListener('click', () => edit(null));

showAccounts();
edit(null);
if (unreadable) showStatus(describeError(unreadable), 'danger');
