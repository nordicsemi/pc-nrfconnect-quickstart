/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import fs from 'node:fs';

import { createStore } from '../../../app/store';
import { getFinishedCrash } from '../helpers';
import {
    fetchCrashReport,
    fetchOrganizations,
    fetchProjectKey,
    fetchProjects,
    finalizeSymbolFile,
    postRegisterDevice,
    provisionAccount,
    requestSymbolUploadUrl,
    uploadSymbolBinary,
} from '../memfaultApi';
import { setAccessToken } from '../memfaultSlice';
import { type RegisterDeviceParams, type SoftwareVersion } from '../types';

/**
 * The only place where the unit tests touch the implementation of the API. When
 * the implementation changes, change this file but not the tests.
 *
 * @param {string} [accessToken] the Memfault token which is already stored
 * @returns {object} a function for each operation of the API
 */
export const createApiClient = (accessToken?: string) => {
    const { dispatch } = createStore();
    if (accessToken) {
        dispatch(setAccessToken(accessToken));
    }

    return {
        getOrganizations: async () => {
            await dispatch(provisionAccount());
            return dispatch(fetchOrganizations());
        },

        getProjects: (orgSlug: string) => dispatch(fetchProjects(orgSlug)),

        getProjectKey: (orgSlug: string, projectSlug: string) =>
            dispatch(fetchProjectKey({ orgSlug, projectSlug })),

        registerDevice: (
            orgSlug: string,
            projectSlug: string,
            params: RegisterDeviceParams,
        ) => dispatch(postRegisterDevice({ orgSlug, projectSlug, ...params })),

        uploadSymbols: async (
            orgSlug: string,
            projectSlug: string,
            elfPath: string,
            softwareVersion?: SoftwareVersion,
        ) => {
            const project = { orgSlug, projectSlug };
            const bytes = await fs.promises.readFile(elfPath);
            const { uploadUrl, uploadToken } = await dispatch(
                requestSymbolUploadUrl(project),
            );
            await dispatch(uploadSymbolBinary({ uploadUrl, bytes }));
            await dispatch(
                finalizeSymbolFile({
                    ...project,
                    uploadToken,
                    softwareVersion,
                }),
            );
        },

        // Returns the date of the newest finished crash
        getCrashBaseline: async (deviceSerial: string) => {
            const report = await dispatch(fetchCrashReport(deviceSerial));
            return getFinishedCrash(report)?.capturedDate ?? null;
        },
    };
};

export type ApiClient = ReturnType<typeof createApiClient>;
