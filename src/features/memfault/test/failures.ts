/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { networkError, type Reply } from './fakeServer';

export const ERROR_STATUSES = [400, 403, 404, 429, 500, 503];

const errorBodies: [string, unknown][] = [
    ['JSON', { error: { message: 'Details from the server' } }],
    ['HTML', '<html><body>Details from the server</body></html>'],
    ['empty', undefined],
];

type Case = [description: string, reply: Reply | Error, message: string];

const statusCase = (status: number): Case => [
    `status ${status}`,
    { status, body: errorBodies[0][1] },
    `(${status})`,
];

/** Failures which must lead to an error for every endpoint. */
export const failures: Case[] = [
    ...ERROR_STATUSES.map(statusCase),
    ...errorBodies.map(
        ([name, body]): Case => [
            `status 500 with ${name} body`,
            { status: 500, body },
            '(500)',
        ],
    ),
    ['network failure', networkError(), 'Failed to fetch'],
];

/** Only finalizing the symbol file accepts a 409. */
export const conflict: Case = statusCase(409);

/** For endpoints which do not refresh the Memfault token. */
export const unauthorized: Case = statusCase(401);

/** For endpoints whose reply is needed. */
export const unusableReplies: [string, Reply][] = [
    ['invalid JSON', { status: 200, body: '<html>Not JSON</html>' }],
    ['empty body', { status: 200 }],
    ['status 204', { status: 204 }],
];

/** For endpoints whose reply is not needed. */
export const emptySuccesses: [string, Reply][] = [
    ['status 200 without body', { status: 200 }],
    ['status 201 without body', { status: 201 }],
    ['status 204', { status: 204 }],
    ['status 200 with JSON body', { status: 200, body: { data: {} } }],
];

/** What can go wrong when the token is refreshed after a 401. */
export const refreshFailures: Case[] = [
    unauthorized,
    statusCase(500),
    ['network failure', networkError(), 'Failed to fetch'],
];

/** The exact texts of errors which do not depend on the endpoint. */
export const exactFailures: [string, Reply | Error, string, string][] = [
    ['network failure', networkError(), 'TypeError', 'Failed to fetch'],
    [
        'empty body',
        { status: 200 },
        'SyntaxError',
        'Unexpected end of JSON input',
    ],
    [
        'truncated JSON',
        { body: '{"data":', contentType: 'application/json' },
        'SyntaxError',
        'Unexpected end of JSON input',
    ],
];
