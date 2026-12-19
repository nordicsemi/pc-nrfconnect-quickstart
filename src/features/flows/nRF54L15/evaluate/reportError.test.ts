/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { logger, telemetry } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { reportEvaluateError } from './reportError';

let logError: jest.SpyInstance;
let sendErrorReport: jest.SpyInstance;

beforeEach(() => {
    logError = jest.spyOn(logger, 'error').mockImplementation();
    sendErrorReport = jest
        .spyOn(telemetry, 'sendErrorReport')
        .mockImplementation();
});

afterEach(() => {
    jest.restoreAllMocks();
});

const reportedMessage = () => sendErrorReport.mock.calls[0][0].message;

it('logs and reports the error once', () => {
    reportEvaluateError('Step', new Error('Failure'));

    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0][0]).toContain('[Step] Failure');
    expect(sendErrorReport).toHaveBeenCalledTimes(1);
    expect(reportedMessage()).toBe('[Step] Failure');
});

it('adds the phase', () => {
    reportEvaluateError('Step', new Error('Failure'), 'phase');

    expect(reportedMessage()).toBe('[Step / phase] Failure');
});

it('logs errors without a stack', () => {
    const error = new Error('Failure');
    error.stack = undefined;

    reportEvaluateError('Step', error);

    expect(logError).toHaveBeenCalledWith('[Step] Failure');
});

it.each([
    ['a string', 'Failure', 'Failure'],
    ['an object with message', { message: 'Failure' }, 'Failure'],
    [
        'an object with status and message',
        { status: 500, message: 'Failure (500)' },
        'Failure (500)',
    ],
    ['undefined', undefined, 'undefined'],
])('accepts %s', (_, error, expected) => {
    reportEvaluateError('Step', error);

    expect(sendErrorReport.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(reportedMessage()).toContain(expected);
});

it('ignores aborted requests', () => {
    reportEvaluateError('Step', new DOMException('Aborted', 'AbortError'));

    expect(logError).not.toHaveBeenCalled();
    expect(sendErrorReport).not.toHaveBeenCalled();
});
