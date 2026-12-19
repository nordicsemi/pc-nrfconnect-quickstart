/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { logger, telemetry } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { createStore } from '../../../../app/store';
import { selectDevice } from '../../../device/deviceSlice';
import { getDeviceInfo } from './cloudEvaluateSlice';
import { readDeviceInfo } from './device';
import { fetchDeviceInfo } from './deviceInfoEffects';
import { device } from './test/setup';

jest.mock('./device');

const mockedRead = jest.mocked(readDeviceInfo);
const info = { serialNumber: 'SN1', swType: 'app', swVersion: '1.0.0' };

let sendErrorReport: jest.SpyInstance;

beforeEach(() => {
    jest.useFakeTimers();
    mockedRead.mockReset();
    jest.spyOn(logger, 'warn').mockImplementation();
    jest.spyOn(logger, 'error').mockImplementation();
    sendErrorReport = jest
        .spyOn(telemetry, 'sendErrorReport')
        .mockImplementation();
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

const run = async () => {
    const store = createStore();
    store.dispatch(selectDevice(device));
    const promise = store.dispatch(fetchDeviceInfo(1));

    expect(getDeviceInfo(store.getState())).toEqual({ status: 'loading' });

    await jest.advanceTimersByTimeAsync(10_000);
    await promise;
    return getDeviceInfo(store.getState());
};

it.each([1, 2, 3])('succeeds on attempt %i', async attempts => {
    for (let i = 1; i < attempts; i += 1) {
        mockedRead.mockRejectedValueOnce(new Error('No reply'));
    }
    mockedRead.mockResolvedValue(info);

    expect(await run()).toEqual({ status: 'success', ...info });
    expect(mockedRead).toHaveBeenCalledTimes(attempts);
    expect(mockedRead).toHaveBeenCalledWith(device, 1);
    expect(sendErrorReport).not.toHaveBeenCalled();
});

it('fails after three attempts and reports only once', async () => {
    mockedRead.mockRejectedValue(new Error('No reply'));

    const result = await run();

    expect(result.status).toBe('error');
    expect(result.message).toContain('No reply');
    expect(mockedRead).toHaveBeenCalledTimes(3);
    expect(sendErrorReport).toHaveBeenCalledTimes(1);
});
