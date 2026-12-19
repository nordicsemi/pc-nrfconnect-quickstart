/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { type ReactNode } from 'react';

import { useGetOrganizationsQuery } from '../../../../memfault/memfaultApi';
import LoadError from './LoadError';
import LoadingScreen from './LoadingScreen';
import SelectProject from './SelectProject';

export default ({ account }: { account: ReactNode }) => {
    const {
        currentData: organizations,
        error,
        isError,
        isFetching,
        refetch,
    } = useGetOrganizationsQuery();

    if (isError) {
        return (
            <LoadError
                account={account}
                message={error.message}
                onRetry={refetch}
            />
        );
    }

    if (!organizations || isFetching) {
        return <LoadingScreen account={account} />;
    }

    if (!organizations.length) {
        return (
            <LoadError
                account={account}
                message="No organizations found for this account"
                onRetry={refetch}
            />
        );
    }

    return <SelectProject account={account} organizations={organizations} />;
};
