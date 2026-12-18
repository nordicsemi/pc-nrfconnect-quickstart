/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import fs from 'node:fs';

import { createStore } from '../../../app/store';
import { getFinishedCrash, toError } from '../helpers';
import {
    fetchCrashReport,
    fetchProjectKey,
    finalizeSymbolFile,
    memfaultApi,
    postRegisterDevice,
    requestSymbolUploadUrl,
    uploadSymbolBinary,
} from '../memfaultApi';
import { setAccessToken } from '../memfaultSlice';
import { type RegisterDeviceParams, type SoftwareVersion } from '../types';

const { endpoints } = memfaultApi;

const failWith =
    (message: string) => (error: Parameters<typeof toError>[1]) => {
        throw toError(message, error);
    };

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
            await dispatch(endpoints.provisionAccount.initiate())
                .unwrap()
                .catch(failWith('Failed to obtain your Memfault account'));
            return dispatch(endpoints.getOrganizations.initiate())
                .unwrap()
                .catch(failWith('Failed to fetch organizations'));
        },

        // Each call sends a request
        getProjects: (orgSlug: string) =>
            dispatch(
                endpoints.getProjects.initiate(orgSlug, { forceRefetch: true }),
            )
                .unwrap()
                .catch(failWith('Failed to fetch projects')),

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
