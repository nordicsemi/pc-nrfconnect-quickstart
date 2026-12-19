/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import {
    type AuthState,
    type AuthStatus,
    type GenericAuthResult,
} from '@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth';

// Replaces the module `@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth`:
//
// jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
//     jest.requireActual('./test/fakeAuth'),
// );

let state: AuthState = { status: 'signedOut' };
let listeners: ((newState: AuthState) => void)[] = [];

const ok = <T>(data: T): Promise<GenericAuthResult<T>> =>
    Promise.resolve({ status: true, data });

export const inMain = {
    getAuthStatus: jest.fn(() => Promise.resolve(state)),
    getIdToken: jest.fn(() => ok('id-token')),
    startSignIn: jest.fn(() => ok(null)),
    cancelSignIn: jest.fn(() => ok(null)),
    singleSignOut: jest.fn(() => ok(null)),
    registerOnStateChanged: jest.fn((listener: (s: AuthState) => void) => {
        listeners.push(listener);
    }),
};

export const authState = (status: AuthStatus): AuthState => ({
    status,
    account:
        status === 'signedOut'
            ? undefined
            : { username: 'user@example.com', name: 'Test User' },
});

/**
 * Sets the state without telling the listeners
 *
 * @param {AuthStatus} status the new status
 * @returns {void}
 */
export const setAuthStatus = (status: AuthStatus) => {
    state = authState(status);
};

/**
 * Changes the state like the launcher does, so it tells all listeners
 *
 * @param {AuthStatus} status the new status
 * @returns {void}
 */
export const changeAuthStatus = (status: AuthStatus) => {
    setAuthStatus(status);
    listeners.forEach(listener => listener(state));
};

export const resetFakeAuth = () => {
    listeners = [];
    setAuthStatus('signedOut');
    inMain.getAuthStatus
        .mockReset()
        .mockImplementation(() => Promise.resolve(state));
    inMain.getIdToken.mockReset().mockImplementation(() => ok('id-token'));
    inMain.startSignIn.mockReset().mockImplementation(() => ok(null));
    inMain.cancelSignIn.mockReset().mockImplementation(() => ok(null));
    inMain.singleSignOut.mockReset().mockImplementation(() => ok(null));
};
