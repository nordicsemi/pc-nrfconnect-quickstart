/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { describeFetchError } from './helpers';

describe('describeFetchError', () => {
    it.each([
        ['a status', { status: 500, data: null }, 'Failed (500)'],
        [
            'a status with a body which is not JSON',
            {
                status: 'PARSING_ERROR',
                originalStatus: 403,
                data: '<Error/>',
                error: 'SyntaxError: x',
            },
            'Failed (403)',
        ],
        [
            'a successful reply which is not JSON',
            {
                status: 'PARSING_ERROR',
                originalStatus: 200,
                data: '<html>',
                error: 'SyntaxError: x',
            },
            'Failed: SyntaxError: x',
        ],
        [
            'a network failure',
            { status: 'FETCH_ERROR', error: 'TypeError: Failed to fetch' },
            'Failed: TypeError: Failed to fetch',
        ],
        [
            'a custom error',
            { status: 'CUSTOM_ERROR', error: 'No session' },
            'Failed: No session',
        ],
    ] as const)('describes %s', (_, error, message) => {
        expect(describeFetchError('Failed', error)).toBe(message);
    });
});
