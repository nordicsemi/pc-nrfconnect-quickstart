/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { deviceInfo } from '@nordicsemiconductor/pc-nrfconnect-shared';
import { type NrfutilDevice } from '@nordicsemiconductor/pc-nrfconnect-shared/nrfutil/device';

import flows, { type Flow } from './index';

export default (device: NrfutilDevice): Flow[] | undefined => {
    const { name } = deviceInfo(device);
    if (!name) return undefined;

    const flowOrFlowsByPca = flows[name];

    // Array means kit has single flow
    if (Array.isArray(flowOrFlowsByPca)) return flowOrFlowsByPca;

    const pcaNumber = device.devkit?.boardVersion?.toUpperCase();
    if (!pcaNumber) return undefined;

    return flowOrFlowsByPca?.[pcaNumber];
};
