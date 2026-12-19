/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { type ReactNode, useEffect } from 'react';
import { IssueBox } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { reportEvaluateError } from '../reportError';
import SubStepFooter from '../SubStepFooter';
import AuthenticateLayout from './AuthenticateLayout';

export default ({
    account,
    message = 'Unknown error',
    onRetry,
}: {
    account: ReactNode;
    message?: string;
    onRetry: () => void;
}) => {
    useEffect(() => {
        reportEvaluateError('Authenticate', new Error(message), 'connect');
    }, [message]);

    return (
        <AuthenticateLayout
            account={account}
            footer={<SubStepFooter onRetry={onRetry} />}
        >
            <IssueBox
                mdiIcon="mdi-lightbulb-alert-outline"
                color="tw-text-red"
                title={message}
            />
        </AuthenticateLayout>
    );
};
