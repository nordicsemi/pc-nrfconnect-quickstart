/*
 * Copyright (c) 2022 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

const sharedConfig =
    require('@nordicsemiconductor/pc-nrfconnect-shared/config/jest.config')();

module.exports = {
    ...sharedConfig,
    testEnvironment:
        '<rootDir>/src/features/flows/nRF54L15/evaluate/test/fetchEnvironment.js',
};
