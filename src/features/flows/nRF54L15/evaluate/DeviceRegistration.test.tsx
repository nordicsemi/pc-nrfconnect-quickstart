/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';

import { getCurrentStepIndex } from '../../../flow/flowSlice';
import { setAccessToken } from '../../../memfault/memfaultSlice';
import {
    conflict,
    failures,
    unauthorized,
} from '../../../memfault/test/failures';
import {
    deferred,
    type FakeServer,
    type Reply,
} from '../../../memfault/test/fakeServer';
import {
    CloudSubStep,
    getRegistration,
    getSubStep,
    setDeviceInfo,
    setSelectedOrgSlug,
    setSelectedProjectSlug,
    setSubStep,
} from './cloudEvaluateSlice';
import { readDeviceInfo } from './device';
import DeviceRegistration from './DeviceRegistration';
import {
    button,
    createTestStore,
    deviceInfo,
    queryButton,
    renderWithStore,
    settle,
    setupWorld,
    type Store,
    teardownWorld,
    VCOM_INDEX,
} from './test/setup';

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('../../../memfault/test/fakeAuth'),
);
jest.mock('./device');
jest.mock('../../../device/deviceLib');

const SUCCESS = 'Your nRF54L15 DK is registered and configured.';

let server: FakeServer;
let store: Store;

beforeEach(() => {
    ({ server } = setupWorld());
    store = createTestStore();
    store.dispatch(setSubStep(CloudSubStep.DEVICE_REGISTRATION));
});

afterEach(() => {
    teardownWorld(server);
});

const authenticate = () => {
    store.dispatch(setAccessToken('stored-token'));
    store.dispatch(setSelectedOrgSlug('org-a'));
    store.dispatch(setSelectedProjectSlug('project-a'));
};

const open = async () => {
    const view = renderWithStore(
        <DeviceRegistration vComIndex={VCOM_INDEX} />,
        store,
    );
    await settle();
    return view;
};

const click = async (name: string) => {
    fireEvent.click(button(name));
    await settle();
};

const expectSuccess = () => {
    expect(screen.getByText(SUCCESS)).toBeInTheDocument();
    expect(button('Continue')).toBeEnabled();
    expect(queryButton('Retry')).not.toBeInTheDocument();
};

describe('authenticated', () => {
    beforeEach(() => {
        authenticate();
        store.dispatch(setDeviceInfo(deviceInfo));
    });

    it('registers once on its own', async () => {
        await open();

        expectSuccess();
        expect(server.routes()).toEqual([
            'projectKey',
            'registerDevice',
            'uploadUrl',
            'uploadFile',
            'finalize',
        ]);
        expect(screen.getByText('org-a')).toBeInTheDocument();
        expect(screen.getByText('project-a')).toBeInTheDocument();
    });

    it.each([
        ['projectKey', 'assign-project-key'],
        ['registerDevice', 'register-device'],
        ['finalize', 'register-device'],
    ] as const)('is in progress during %s', async (route, stage) => {
        const reply = deferred<Reply>();
        server.reply(route, reply.promise);
        await open();

        expect(getRegistration(store.getState())).toEqual({
            status: 'loading',
            stage,
        });
        [
            'Assign project key to the device',
            'Reset device',
            'Register device online',
        ].forEach(label => expect(screen.getByText(label)).toBeInTheDocument());
        expect(button('Continue')).toBeDisabled();

        reply.resolve({ body: { data: [{ token: 'project-key' }] } });
        await settle();

        expectSuccess();
    });

    describe.each([
        'projectKey',
        'registerDevice',
        'uploadUrl',
        'uploadFile',
        'finalize',
    ] as const)('failure of %s', route => {
        it.each([
            ...failures,
            unauthorized,
            ...(route === 'finalize' ? [] : [conflict]),
        ])('shows an error on %s', async (_, reply, detail) => {
            server.reply(route, reply);
            await open();

            expect(
                screen.getByText(detail, { exact: false }),
            ).toBeInTheDocument();
            expect(button('Retry')).toBeEnabled();
            expect(queryButton('Skip')).not.toBeInTheDocument();
            expect(queryButton('Continue')).not.toBeInTheDocument();
            expect(screen.queryByText(SUCCESS)).not.toBeInTheDocument();
        });
    });

    it('recovers with Retry', async () => {
        server.reply('registerDevice', { status: 500 }, { status: 201 });
        await open();
        await click('Retry');

        expectSuccess();
        expect(server.requestsTo('projectKey')).toHaveLength(2);
        expect(server.requestsTo('registerDevice')).toHaveLength(2);
    });

    it('can be skipped after Retry failed', async () => {
        server.reply('registerDevice', { status: 500 }, { status: 503 });
        await open();
        await click('Retry');

        expect(screen.getByText('(503)', { exact: false })).toBeInTheDocument();
        expect(button('Retry')).toBeEnabled();

        await click('Skip');

        expect(getCurrentStepIndex(store.getState())).toBe(1);
    });

    it('does not register again when returning', async () => {
        const view = await open();
        view.unmount();
        const { length } = server.requests;
        await open();

        expectSuccess();
        expect(server.requests).toHaveLength(length);
    });

    it('registers again after another project was selected', async () => {
        const view = await open();
        view.unmount();
        store.dispatch(setSelectedProjectSlug('project-b'));
        await open();

        expectSuccess();
        expect(server.requestsTo('registerDevice').map(r => r.url)).toEqual([
            expect.stringContaining('/project-a/'),
            expect.stringContaining('/project-b/'),
        ]);
    });

    it('Back returns to Authenticate', async () => {
        await open();
        await click('Back');

        expect(getSubStep(store.getState())).toBe(CloudSubStep.AUTHENTICATE);
    });
});

describe('without device info', () => {
    beforeEach(authenticate);

    it('reads it first', async () => {
        await open();

        expect(readDeviceInfo).toHaveBeenCalledTimes(1);
        expectSuccess();
    });

    it('shows that it is being read', async () => {
        jest.mocked(readDeviceInfo).mockReturnValue(new Promise(() => {}));
        await open();

        expect(
            screen.getByText('Reading device information…'),
        ).toBeInTheDocument();
        expect(button('Continue')).toBeDisabled();
        expect(server.requests).toHaveLength(0);
    });

    it('can be read again after a failure', async () => {
        jest.useFakeTimers();
        jest.mocked(readDeviceInfo).mockRejectedValue(new Error('No reply'));
        await open();
        await act(() => jest.advanceTimersByTimeAsync(10_000));

        expect(
            screen.getByText('No reply', { exact: false }),
        ).toBeInTheDocument();
        expect(button('Skip')).toBeEnabled();
        expect(server.requests).toHaveLength(0);

        jest.mocked(readDeviceInfo).mockResolvedValue(deviceInfo);
        await click('Retry');

        expectSuccess();
        jest.useRealTimers();
    });
});

describe('not authenticated', () => {
    it('shows an error and sends no requests', async () => {
        store.dispatch(setDeviceInfo(deviceInfo));
        await open();

        expect(
            screen.getByText('Failed to obtain project details', {
                exact: false,
            }),
        ).toBeInTheDocument();
        expect(queryButton('Retry')).not.toBeInTheDocument();
        expect(server.requests).toHaveLength(0);

        await click('Skip');

        expect(getCurrentStepIndex(store.getState())).toBe(1);
    });
});
