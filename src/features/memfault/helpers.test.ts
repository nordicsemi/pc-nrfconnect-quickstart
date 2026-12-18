/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { toError } from './helpers';

describe('toError', () => {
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
        [
            'an exception',
            { name: 'TypeError', message: 'x is null' },
            'Failed: TypeError: x is null',
        ],
    ] as const)('describes %s', (_, error, message) => {
        const result = toError('Failed', error);

        expect(result).toBeInstanceOf(Error);
        expect(result.message).toBe(message);
    });

    it('keeps an AbortError recognizable', () => {
        const error = toError('Failed', {
            name: 'AbortError',
            message: 'Aborted',
        });

        expect(error.name).toBe('AbortError');
    });
});
