/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';

import { type Choice, setChoice } from '../../../device/deviceSlice';
import { getCurrentStepIndex } from '../../../flow/flowSlice';
import { getAccessToken } from '../../../memfault/memfaultSlice';
import {
    changeAuthStatus,
    setAuthStatus,
} from '../../../memfault/test/fakeAuth';
import {
    deferred,
    type FakeServer,
    org,
    project,
    type Reply,
} from '../../../memfault/test/fakeServer';
import CloudEvaluate from '.';
import {
    CloudSubStep,
    getCrashReport,
    getDeviceInfo,
    getMemfault,
    getRegistration,
    getSubStep,
    setSubStep,
} from './cloudEvaluateSlice';
import { readDeviceInfo } from './device';
import {
    button,
    choice,
    createTestStore,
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

const crashReport = (date: string): Reply => ({
    body: {
        status: 'processed',
        crash: {
            reason: 'Assert',
            title: 'Assert at main',
            captured_date: date,
            frames: [],
        },
    },
});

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

const open = async () => {
    const view = renderWithStore(
        <CloudEvaluate vComIndex={VCOM_INDEX} />,
        store,
    );
    await settle();
    return view;
};

const click = async (name: string) => {
    fireEvent.click(button(name));
    await settle();
};

const signOutInLauncher = async () => {
    act(() => changeAuthStatus('signedOut'));
    await settle();
};

const subStep = () => getSubStep(store.getState());

const expectNoSession = () => {
    const memfault = getMemfault(store.getState());
    expect(getAccessToken(store.getState())).toBeUndefined();
    expect(memfault.selectedOrgSlug).toBeUndefined();
    expect(memfault.selectedProjectSlug).toBeUndefined();
    expect(getRegistration(store.getState()).status).toBe('idle');
};

it('leads through all sub-steps', async () => {
    server.reply(
        'crashReport',
        crashReport('2026-12-01T10:00:00Z'),
        crashReport('2026-12-01T10:05:00Z'),
    );
    jest.useFakeTimers();
    await open();

    expect(readDeviceInfo).toHaveBeenCalledTimes(1);
    expect(subStep()).toBe(CloudSubStep.ESTABLISH_CONNECTION);
    await click('Continue');

    expect(subStep()).toBe(CloudSubStep.TRY_LBS);
    expect(server.requests).toHaveLength(0);
    await click('Continue');

    expect(subStep()).toBe(CloudSubStep.TEST_CRASH);
    await act(() => jest.advanceTimersByTimeAsync(5000));
    await settle();
    await click('Continue');
    jest.useRealTimers();

    expect(subStep()).toBe(CloudSubStep.AUTHENTICATE);
    await click('Continue');

    expect(subStep()).toBe(CloudSubStep.DEVICE_REGISTRATION);
    expect(
        screen.getByText('Your nRF54L15 DK is registered and configured.'),
    ).toBeInTheDocument();
    expect(server.routes().filter(route => route !== 'crashReport')).toEqual([
        'provision',
        'token',
        'organizations',
        'projects',
        'projectKey',
        'registerDevice',
        'uploadUrl',
        'uploadFile',
        'finalize',
    ]);
    expect(readDeviceInfo).toHaveBeenCalledTimes(1);
    expect(errorReports()).toEqual([]);

    await click('Continue');
    expect(getCurrentStepIndex(store.getState())).toBe(1);
});

describe('signing out in the launcher', () => {
    it('clears the session on Authenticate', async () => {
        store.dispatch(setSubStep(CloudSubStep.AUTHENTICATE));
        await open();
        expect(button('Continue')).toBeEnabled();

        await signOutInLauncher();

        expect(subStep()).toBe(CloudSubStep.AUTHENTICATE);
        expectNoSession();
        expect(button('Continue')).toBeDisabled();
        expect(screen.getByText('Sign in to continue.')).toBeInTheDocument();
    });

    it('returns from registration to Authenticate', async () => {
        store.dispatch(setSubStep(CloudSubStep.AUTHENTICATE));
        await open();
        await click('Continue');
        expect(getRegistration(store.getState()).status).toBe('success');

        await signOutInLauncher();

        expect(subStep()).toBe(CloudSubStep.AUTHENTICATE);
        expectNoSession();
    });

    it.each([
        CloudSubStep.ESTABLISH_CONNECTION,
        CloudSubStep.TRY_LBS,
        CloudSubStep.TEST_CRASH,
    ])('stays on sub-step %i', async current => {
        store.dispatch(setSubStep(current));
        await open();

        await signOutInLauncher();

        expect(subStep()).toBe(current);
        expectNoSession();
    });

    it('shows only the data of the next user', async () => {
        store.dispatch(setSubStep(CloudSubStep.AUTHENTICATE));
        await open();
        await signOutInLauncher();

        const lateReply = deferred<Reply>();
        server.reply('organizations', lateReply.promise);
        server.reply('projects', { body: { data: [project('b')] } });
        act(() => changeAuthStatus('signedIn'));
        await settle();

        expect(screen.queryByText('Org a')).not.toBeInTheDocument();
        expect(screen.queryByText('Project a')).not.toBeInTheDocument();

        lateReply.resolve({ body: { data: [org('b')] } });
        await settle();

        expect(getMemfault(store.getState())).toMatchObject({
            selectedOrgSlug: 'org-b',
            selectedProjectSlug: 'project-b',
        });
        expect(button('Continue')).toBeEnabled();
    });
});

it('starts from the beginning after choosing other firmware', async () => {
    store.dispatch(setSubStep(CloudSubStep.AUTHENTICATE));
    const view = await open();
    await click('Continue');
    view.unmount();

    store.dispatch(setChoice({ ...choice, name: 'Other' } as Choice));

    expect(subStep()).toBe(CloudSubStep.ESTABLISH_CONNECTION);
    expect(getDeviceInfo(store.getState()).status).toBe('idle');
    expect(getCrashReport(store.getState())).toBeUndefined();
    expect(getRegistration(store.getState()).status).toBe('idle');
    expect(getMemfault(store.getState())).toEqual({
        selectedOrgSlug: undefined,
        selectedProjectSlug: undefined,
    });
});

it('can register again after choosing other firmware', async () => {
    store.dispatch(setSubStep(CloudSubStep.AUTHENTICATE));
    const view = await open();
    await click('Continue');
    view.unmount();
    store.dispatch(setChoice({ ...choice, name: 'Other' } as Choice));

    store.dispatch(setSubStep(CloudSubStep.AUTHENTICATE));
    await open();
    await click('Continue');

    expect(getRegistration(store.getState()).status).toBe('success');
    expect(server.requestsTo('registerDevice')).toHaveLength(2);
});
