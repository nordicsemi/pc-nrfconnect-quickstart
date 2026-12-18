/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

export type AsyncStatus = 'idle' | 'loading' | 'success' | 'error';

export interface DeviceInfo {
    serialNumber: string;
    swType?: string;
    swVersion?: string;
    hwVersion?: string;
}
