/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

const { TestEnvironment } = require('jest-environment-jsdom');

// jsdom lacks the fetch API, so take it from Node. AbortController has to come
// from Node too, because Node's Request rejects the signals created by jsdom.
module.exports = class FetchEnvironment extends TestEnvironment {
    constructor(...args) {
        super(...args);

        Object.assign(this.global, {
            AbortController,
            AbortSignal,
            Blob,
            fetch,
            Headers,
            Request,
            Response,
        });
    }
};
