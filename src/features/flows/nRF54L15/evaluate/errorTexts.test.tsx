/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { screen } from '@testing-library/react';

import { setAccessToken } from '../../../memfault/memfaultSlice';
import { exactFailures } from '../../../memfault/test/failures';
import { inMain as auth, setAuthStatus } from '../../../memfault/test/fakeAuth';
import {
    type FakeServer,
    type RouteName,
} from '../../../memfault/test/fakeServer';
import Authenticate from './Authenticate';
import {
    setDeviceInfo,
    setSelectedOrgSlug,
    setSelectedProjectSlug,
} from './cloudEvaluateSlice';
import DeviceRegistration from './DeviceRegistration';
import {
    createTestStore,
    deviceInfo,
    renderWithStore,
    settle,
    setupWorld,
    type Store,
    teardownWorld,
    VCOM_INDEX,
} from './test/setup';
import TestCrash from './TestCrash';

// The other tests check only the relevant part of the error texts. This file
// makes sure that nobody changes the complete texts by accident.

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('../../../memfault/test/fakeAuth'),
);
jest.mock('./device');
jest.mock('../../../device/deviceLib');

let server: FakeServer;
let errorReports: () => string[];
let store: Store;

beforeEach(() => {
    ({ server, errorReports } = setupWorld());
    store = createTestStore();
    setAuthStatus('signedIn');
});

afterEach(() => {
    teardownWorld(server);
});

const expectTexts = async (
    element: React.ReactElement,
    errorName: string,
    reported: string,
) => {
    renderWithStore(element, store);
    await settle();

    // The shown text contains the context which is only meant for the report
    expect(screen.getByText(`${errorName}: ${reported}`)).toBeInTheDocument();
    expect(errorReports()).toEqual([reported]);
};

const withReply = (route: RouteName) =>
    !['provision', 'registerDevice', 'uploadFile', 'finalize'].includes(route);
const failuresOf = (route: RouteName) =>
    withReply(route) ? exactFailures : exactFailures.slice(0, 1);

describe.each([
    ['provision', 'Failed to obtain your Memfault account'],
    ['token', 'Failed to obtain Memfault access token'],
    ['organizations', 'Failed to fetch organizations'],
    ['projects', 'Failed to fetch projects'],
] as const)('Authenticate: %s', (route, message) => {
    it('status', async () => {
        server.reply(route, { status: 500 });

        await expectTexts(
            <Authenticate />,
            'HttpError',
            `[Authenticate / connect] ${message} (500)`,
        );
    });

    it.each(failuresOf(route))('%s', async (_, reply, name, detail) => {
        server.reply(route, reply);

        await expectTexts(
            <Authenticate />,
            name,
            `[Authenticate / connect] ${detail}`,
        );
    });
});

describe('Authenticate: ID token', () => {
    it('is missing', async () => {
        auth.getIdToken.mockResolvedValue({ status: false, error: 'Expired' });

        await expectTexts(
            <Authenticate />,
            'Error',
            '[Authenticate / connect] Expired',
        );
    });

    it('cannot be fetched', async () => {
        auth.getIdToken.mockRejectedValue(new TypeError('No launcher'));

        await expectTexts(
            <Authenticate />,
            'TypeError',
            '[Authenticate / connect] No launcher',
        );
    });
});

describe.each([
    [
        'projectKey',
        'get-project-key',
        'HttpError',
        'Failed to fetch project key',
    ],
    ['registerDevice', 'register', 'HttpError', 'Device registration failed'],
    [
        'uploadUrl',
        'upload-symbols',
        'HttpError',
        'Failed to request upload URL',
    ],
    ['uploadFile', 'upload-symbols', 'Error', 'Failed to upload symbol file'],
    [
        'finalize',
        'upload-symbols',
        'HttpError',
        'Failed to finalize symbol file',
    ],
] as const)('DeviceRegistration: %s', (route, phase, errorName, message) => {
    beforeEach(() => {
        store.dispatch(setAccessToken('stored-token'));
        store.dispatch(setSelectedOrgSlug('org-a'));
        store.dispatch(setSelectedProjectSlug('project-a'));
        store.dispatch(setDeviceInfo(deviceInfo));
    });

    it('status', async () => {
        server.reply(route, { status: 500 });

        await expectTexts(
            <DeviceRegistration vComIndex={VCOM_INDEX} />,
            errorName,
            `[Device registration / ${phase}] ${message} (500)`,
        );
    });

    it.each(failuresOf(route))('%s', async (_, reply, name, detail) => {
        server.reply(route, reply);

        await expectTexts(
            <DeviceRegistration vComIndex={VCOM_INDEX} />,
            name,
            `[Device registration / ${phase}] ${detail}`,
        );
    });
});

describe('TestCrash', () => {
    const message = 'Failed to fetch crash report from the cloud';

    describe.each([
        ['fetch-baseline', []],
        ['poll-crash', [{ body: { status: 'waiting', crash: null } }]],
    ])('%s', (phase, before) => {
        beforeEach(() => {
            store.dispatch(setDeviceInfo(deviceInfo));
        });

        it('status', async () => {
            server.reply('crashReport', ...before, { status: 500 });

            await expectTexts(
                <TestCrash vComIndex={VCOM_INDEX} />,
                'Error',
                `[Test crash / ${phase}] ${message}. Error: ${message} (500)`,
            );
        });

        it.each(exactFailures)('%s', async (_, reply, name, detail) => {
            server.reply('crashReport', ...before, reply);

            await expectTexts(
                <TestCrash vComIndex={VCOM_INDEX} />,
                'Error',
                `[Test crash / ${phase}] ${message}. ${name}: ${detail}`,
            );
        });
    });
});
