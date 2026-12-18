/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { Spinner } from '@nordicsemiconductor/pc-nrfconnect-shared';

export default ({ label }: { label: string }) => (
    <div className="tw-flex tw-flex-row tw-items-center tw-gap-3">
        <Spinner size="sm" />
        <span className="tw-text-xs">{label}</span>
    </div>
);
