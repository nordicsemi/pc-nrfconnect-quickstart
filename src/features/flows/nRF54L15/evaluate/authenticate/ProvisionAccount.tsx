/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { type ReactNode } from 'react';

import { useProvisionAccountQuery } from '../../../../memfault/memfaultApi';
import LoadError from './LoadError';
import LoadingScreen from './LoadingScreen';
import SelectOrganization from './SelectOrganization';

export default ({ account }: { account: ReactNode }) => {
    const { error, isError, isSuccess, refetch } = useProvisionAccountQuery();

    if (isError) {
        return (
            <LoadError
                account={account}
                message={error.message}
                onRetry={refetch}
            />
        );
    }

    if (!isSuccess) return <LoadingScreen account={account} />;

    return <SelectOrganization account={account} />;
};
