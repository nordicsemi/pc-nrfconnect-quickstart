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
    reported: string,
    // The shown text contains the context which is only meant for the report
    shown = `Error: ${reported}`,
) => {
    renderWithStore(element, store);
    await settle();

    expect(screen.getByText(shown)).toBeInTheDocument();
    expect(errorReports()).toEqual([reported]);
};

const withReply = (route: RouteName) =>
    !['provision', 'registerDevice', 'uploadFile', 'finalize'].includes(route);
const failuresOf = (route: RouteName) =>
    withReply(route) ? exactFailures : exactFailures.slice(0, 1);

describe.each([
    ['provision', 'Failed to obtain your Memfault account'],
    [
        'token',
        'Failed to fetch organizations: Failed to obtain Memfault access token',
    ],
    ['organizations', 'Failed to fetch organizations'],
    ['projects', 'Failed to fetch projects'],
] as const)('Authenticate: %s', (route, message) => {
    it('status', async () => {
        server.reply(route, { status: 500 });

        await expectTexts(
            <Authenticate />,
            `[Authenticate / connect] ${message} (500)`,
            `${message} (500)`,
        );
    });

    it.each(failuresOf(route))('%s', async (_, reply, cause) => {
        server.reply(route, reply);

        await expectTexts(
            <Authenticate />,
            `[Authenticate / connect] ${message}: ${cause}`,
            `${message}: ${cause}`,
        );
    });
});

describe('Authenticate: ID token', () => {
    it('is missing', async () => {
        auth.getIdToken.mockResolvedValue({ status: false, error: 'Expired' });

        await expectTexts(
            <Authenticate />,
            '[Authenticate / connect] Failed to obtain your Memfault account: Expired',
            'Failed to obtain your Memfault account: Expired',
        );
    });

    it('cannot be fetched', async () => {
        auth.getIdToken.mockRejectedValue(new TypeError('No launcher'));

        await expectTexts(
            <Authenticate />,
            '[Authenticate / connect] Failed to obtain your Memfault account: TypeError: No launcher',
            'Failed to obtain your Memfault account: TypeError: No launcher',
        );
    });
});

describe.each([
    ['projectKey', 'get-project-key', 'Failed to fetch project key'],
    ['registerDevice', 'register', 'Device registration failed'],
    ['uploadUrl', 'upload-symbols', 'Failed to request upload URL'],
    ['uploadFile', 'upload-symbols', 'Failed to upload symbol file'],
    ['finalize', 'upload-symbols', 'Failed to finalize symbol file'],
] as const)('DeviceRegistration: %s', (route, phase, message) => {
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
            `[Device registration / ${phase}] ${message} (500)`,
        );
    });

    it.each(failuresOf(route))('%s', async (_, reply, cause) => {
        server.reply(route, reply);

        await expectTexts(
            <DeviceRegistration vComIndex={VCOM_INDEX} />,
            `[Device registration / ${phase}] ${message}: ${cause}`,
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
                `[Test crash / ${phase}] ${message} (500)`,
            );
        });

        it.each(exactFailures)('%s', async (_, reply, cause) => {
            server.reply('crashReport', ...before, reply);

            await expectTexts(
                <TestCrash vComIndex={VCOM_INDEX} />,
                `[Test crash / ${phase}] ${message}: ${cause}`,
            );
        });
    });
});
