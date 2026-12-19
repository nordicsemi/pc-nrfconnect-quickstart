/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { Provider } from 'react-redux';
import {
    logger,
    persistNickname,
    telemetry,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import { act, render, screen } from '@testing-library/react';
import fs from 'node:fs';

import { createStore } from '../../../../../app/store';
import { reset as resetDevice } from '../../../../device/deviceLib';
import { type DeviceWithSerialnumber } from '../../../../device/deviceLib';
import {
    type Choice,
    selectDevice,
    setChoice,
} from '../../../../device/deviceSlice';
import { setFlow } from '../../../../flow/flowSlice';
import { resetFakeAuth } from '../../../../memfault/test/fakeAuth';
import {
    type FakeServer,
    startFakeServer,
} from '../../../../memfault/test/fakeServer';
import { readDeviceInfo, setDeviceName, setDeviceProjectKey } from '../device';

export const VCOM_INDEX = 1;
export const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0xff, 0x0a]);

export const device = {
    id: 1,
    serialNumber: '001057700001',
    traits: { jlink: true },
    serialPorts: [{ comName: '/dev/tty0' }, { comName: '/dev/tty1' }],
} as unknown as DeviceWithSerialnumber;

export const choice = {
    name: 'nRF Cloud Bluetooth Quick Start',
    type: 'jlink-batch',
    programmingOptions: {
        firmwareList: [{ file: 'fw.hex', elfFile: 'fw.elf' }],
    },
} as unknown as Choice;

export const deviceInfo = {
    serialNumber: 'MFLT1',
    swType: 'app',
    swVersion: '1.0.0',
    hwVersion: 'hw1',
};

export type Store = ReturnType<typeof createStore>;

export const createTestStore = () => {
    const store = createStore();
    store.dispatch(selectDevice(device));
    store.dispatch(setChoice(choice));
    store.dispatch(setFlow(['Evaluate', 'Next step']));
    return store;
};

export const renderWithStore = (element: React.ReactElement, store: Store) =>
    render(<Provider store={store}>{element}</Provider>);

/**
 * Prepares everything outside of the app. The test file itself must mock the
 * modules `ipc/auth`, `./device` and `deviceLib`.
 *
 * @returns {object} the fake server and the error reports
 */
export const setupWorld = () => {
    resetFakeAuth();
    persistNickname(device.serialNumber, '');
    const server = startFakeServer();

    jest.mocked(readDeviceInfo).mockReset().mockResolvedValue(deviceInfo);
    jest.mocked(setDeviceProjectKey).mockReset().mockResolvedValue();
    jest.mocked(setDeviceName).mockReset().mockResolvedValue();
    jest.mocked(resetDevice)
        .mockReset()
        .mockResolvedValue(undefined as never);

    const readFile = jest.spyOn(fs.promises, 'readFile').mockResolvedValue(ELF);
    jest.spyOn(logger, 'debug').mockImplementation();
    jest.spyOn(logger, 'warn').mockImplementation();
    jest.spyOn(logger, 'error').mockImplementation();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(telemetry, 'sendEvent').mockImplementation();
    const sendErrorReport = jest
        .spyOn(telemetry, 'sendErrorReport')
        .mockImplementation();
    Element.prototype.scrollIntoView = jest.fn();

    return {
        server,
        readFile,
        errorReports: (): string[] =>
            sendErrorReport.mock.calls.map(([error]) =>
                error instanceof Error ? error.message : error,
            ),
    };
};

export const teardownWorld = (server: FakeServer) => {
    server.stop();
    jest.restoreAllMocks();
    expect(server.unexpected).toEqual([]);
};

const realSetTimeout = setTimeout;

/**
 * Waits until all replies which are already available are processed. Works also
 * with fake timers.
 *
 * @returns {Promise<void>} when done
 */
export const settle = () =>
    act(async () => {
        for (let i = 0; i < 10; i += 1) {
            // eslint-disable-next-line no-await-in-loop -- the rounds have to run one after the other
            await new Promise(resolve => {
                realSetTimeout(resolve, 0);
            });
        }
    });

export const button = (name: string) => screen.getByRole('button', { name });
export const queryButton = (name: string) =>
    screen.queryByRole('button', { name });
