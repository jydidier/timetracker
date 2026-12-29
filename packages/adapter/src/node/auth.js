/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { ServiceError } from './errors.js';

/**
 * Turns the "auth" part of an account into tsdav options. OAuth can be added
 * here as another entry, without any change to the rest of the service.
 */
const authenticators = {
    basic: (account) => ({
        authMethod: 'Basic',
        credentials: { username: account.username, password: account.auth.password }
    })
};

export const getAuthOptions = (account) => {
    const type = account.auth?.type;
    if (!Object.hasOwn(authenticators, type ?? '')) {
        throw new ServiceError('unsupported', `Unsupported authentication type: ${type}`);
    }
    return authenticators[type](account);
};
