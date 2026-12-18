/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { Button } from '@nordicsemiconductor/pc-nrfconnect-shared';
import {
    type AuthState,
    inMain as auth,
} from '@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth';

import { useAppDispatch } from '../../../../../app/store';
import { endMemfaultSession } from '../../../../memfault/memfaultApi';

export default ({ authState }: { authState: AuthState }) => {
    const dispatch = useAppDispatch();
    const { account, status } = authState;

    const signOut = async () => {
        await auth.singleSignOut();
        dispatch(endMemfaultSession());
    };

    return (
        <div className="tw-flex tw-flex-row tw-justify-between">
            <p className="tw-leading-none">
                Signed in as <b>{account?.name ?? account?.username}</b>
            </p>
            <Button
                variant="link-button"
                size="sm"
                onClick={signOut}
                disabled={status === 'signingOut'}
            >
                {status === 'signingOut' ? 'Signing out…' : 'Sign out'}
            </Button>
        </div>
    );
};
