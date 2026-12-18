/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { useEffect, useRef, useState } from 'react';
import {
    type AuthState,
    inMain as auth,
} from '@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth';

import { useAppDispatch } from '../../../../app/store';
import telemetryThunk from '../../../flow/telemetryThunk';
import Account from './authenticate/Account';
import AuthenticateLayout from './authenticate/AuthenticateLayout';
import ProvisionAccount from './authenticate/ProvisionAccount';
import SignIn from './authenticate/SignIn';
import SubStepFooter from './SubStepFooter';

export default () => {
    const dispatch = useAppDispatch();
    const [authState, setAuthState] = useState<AuthState | null>(null);
    const signInStarted = useRef(false);
    const signOutStarted = useRef(false);

    useEffect(() => {
        auth.getAuthStatus().then(setAuthState);
        auth.registerOnStateChanged(state => {
            if (state.status === 'signingIn') {
                signInStarted.current = true;
                dispatch(telemetryThunk('Authenticate - Signing in'));
            } else if (signInStarted.current && state.status === 'signedIn') {
                signInStarted.current = false;
                dispatch(telemetryThunk('Authenticate - Signed in'));
            } else if (signInStarted.current && state.status === 'signedOut') {
                signInStarted.current = false;
                dispatch(telemetryThunk('Authenticate - Sign-in cancelled'));
            }

            if (state.status === 'signingOut') {
                signOutStarted.current = true;
                dispatch(telemetryThunk('Authenticate - Signing out'));
            } else if (signOutStarted.current && state.status === 'signedOut') {
                signOutStarted.current = false;
                dispatch(telemetryThunk('Authenticate - Signed out'));
            }

            setAuthState(state);
        });
    }, [dispatch]);

    switch (authState?.status) {
        case 'signedIn':
            return (
                <ProvisionAccount account={<Account authState={authState} />} />
            );
        case 'signingOut':
            return (
                <AuthenticateLayout
                    account={<Account authState={authState} />}
                    footer={<SubStepFooter disabled />}
                />
            );
        default:
            return <SignIn authStatus={authState?.status} />;
    }
};
