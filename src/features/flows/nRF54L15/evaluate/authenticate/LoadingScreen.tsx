/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { type ReactNode } from 'react';

import Loading from '../Loading';
import SubStepFooter from '../SubStepFooter';
import AuthenticateLayout from './AuthenticateLayout';

export default ({ account }: { account: ReactNode }) => (
    <AuthenticateLayout account={account} footer={<SubStepFooter disabled />}>
        <Loading label="Loading organizations and projects…" />
    </AuthenticateLayout>
);
