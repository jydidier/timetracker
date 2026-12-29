/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/**
 * Error sent back to the pages. Codes: "auth", "conflict", "network",
 * "not-found", "http", "unsupported" and "internal".
 */
export class ServiceError extends Error {
    constructor(code, message, options) {
        super(message, options);
        this.code = code;
    }
}

/* tsdav only throws plain errors: deduce what the user can do about them. */
export const toServiceError = (error) => {
    if (error instanceof ServiceError) return error;
    const message = error?.message ?? String(error);
    if (/invalid credentials|\b40[13]\b|unauthori[sz]ed|forbidden/i.test(message)) {
        return new ServiceError('auth', message, { cause: error });
    }
    if (error?.cause?.code || /fetch failed|network|timeout/i.test(message)) {
        const detail = error?.cause?.message;
        return new ServiceError('network', detail ? `${message}: ${detail}` : message, { cause: error });
    }
    return new ServiceError('internal', message, { cause: error });
};

export const checkResponse = (response, action) => {
    if (response.ok) return response;
    const message = `${action}: ${response.status} ${response.statusText}`;
    switch (response.status) {
        case 401:
        case 403: throw new ServiceError('auth', message);
        case 404: throw new ServiceError('not-found', message);
        case 412: throw new ServiceError('conflict', message);
        default: throw new ServiceError('http', message);
    }
};
