/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { useState } from 'react';
import {
    Button,
    describeError,
    IssueBox,
    Spinner,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import {
    type AuthState,
    inMain as auth,
} from '@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth';

import Logomark from '../../../../../../resources/Logomark.svg';
import { useAppDispatch } from '../../../../../app/store';
import { endMemfaultSession } from '../../../../memfault/memfaultApi';
import { reportEvaluateError } from '../reportError';
import SubStepFooter from '../SubStepFooter';
import AuthenticateLayout from './AuthenticateLayout';

export default ({ authStatus }: { authStatus?: AuthState['status'] }) => {
    const dispatch = useAppDispatch();
    const [authError, setAuthError] = useState<string | null>(null);

    const isAuthenticating = authStatus === 'signingIn';
    const needsReauth = authStatus === 'interactionRequired';

    const signIn = async () => {
        setAuthError(null);
        // Before signing in, because the requests start as soon as it is done
        dispatch(endMemfaultSession());
        try {
            const signInResult = await auth.startSignIn();
            if (!signInResult.status) {
                reportEvaluateError(
                    'Authenticate',
                    signInResult.error,
                    'sign-in',
                );
                setAuthError(signInResult.error);
            }
        } catch (e) {
            reportEvaluateError('Authenticate', e, 'sign-in');
            setAuthError(describeError(e));
        }
    };

    return (
        <AuthenticateLayout footer={<SubStepFooter disabled />}>
            <p className={needsReauth ? 'tw-text-red' : ''}>
                {needsReauth
                    ? 'Your session has expired. Sign in again.'
                    : 'Sign in to continue.'}
            </p>
            <div className="tw-flex tw-flex-col tw-gap-6">
                <div className="tw-flex tw-flex-row tw-gap-2.5">
                    <Button
                        variant="link-button"
                        size="xl"
                        onClick={signIn}
                        className="tw-w-fit"
                        disabled={isAuthenticating}
                    >
                        <div className="tw-flex tw-flex-row tw-items-center tw-justify-center tw-gap-2">
                            <img
                                src={Logomark}
                                alt="myNordic logo"
                                className="tw-h-[17px] tw-w-[20px]"
                            />
                            <span>
                                Sign in with myNordic to register your device
                            </span>
                            {isAuthenticating && <Spinner size="sm" />}
                        </div>
                    </Button>
                    {isAuthenticating && (
                        <Button
                            variant="secondary"
                            size="lg"
                            onClick={() => auth.cancelSignIn()}
                        >
                            Cancel
                        </Button>
                    )}
                </div>
                {authError && (
                    <IssueBox
                        mdiIcon="mdi-lightbulb-alert-outline"
                        color="tw-text-red"
                        title={authError}
                    />
                )}
            </div>
        </AuthenticateLayout>
    );
};
