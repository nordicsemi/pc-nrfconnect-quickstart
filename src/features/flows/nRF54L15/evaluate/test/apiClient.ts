/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import fs from 'fs';

import { createStore } from '../../../../../app/store';
import { setAccessToken } from '../cloudEvaluateSlice';
import {
    getFinishedCrash,
    memfaultApi,
    resultOf,
    untracked,
} from '../memfaultApi';
import { type RegisterDeviceParams, type SoftwareVersion } from '../types';

const api = memfaultApi.endpoints;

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
            await resultOf(
                dispatch(api.provisionAccount.initiate(undefined, untracked)),
            );
            return resultOf(
                dispatch(api.getOrganizations.initiate(undefined, untracked)),
            );
        },

        getProjects: (orgSlug: string) =>
            resultOf(dispatch(api.getProjects.initiate(orgSlug, untracked))),

        getProjectKey: (orgSlug: string, projectSlug: string) =>
            resultOf(
                dispatch(
                    api.getProjectKey.initiate(
                        { orgSlug, projectSlug },
                        untracked,
                    ),
                ),
            ),

        registerDevice: (
            orgSlug: string,
            projectSlug: string,
            params: RegisterDeviceParams,
        ) =>
            resultOf(
                dispatch(
                    api.registerDevice.initiate(
                        { orgSlug, projectSlug, ...params },
                        untracked,
                    ),
                ),
            ),

        uploadSymbols: async (
            orgSlug: string,
            projectSlug: string,
            elfPath: string,
            softwareVersion?: SoftwareVersion,
        ) => {
            const project = { orgSlug, projectSlug };
            const bytes = await fs.promises.readFile(elfPath);
            const { uploadUrl, uploadToken } = await resultOf(
                dispatch(
                    api.requestSymbolUploadUrl.initiate(project, untracked),
                ),
            );
            await resultOf(
                dispatch(
                    api.uploadSymbolBinary.initiate(
                        { uploadUrl, bytes },
                        untracked,
                    ),
                ),
            );
            await resultOf(
                dispatch(
                    api.finalizeSymbolFile.initiate(
                        { ...project, uploadToken, softwareVersion },
                        untracked,
                    ),
                ),
            );
        },

        // Returns the date of the newest finished crash
        getCrashBaseline: async (deviceSerial: string) => {
            const report = await resultOf(
                dispatch(api.getCrashReport.initiate(deviceSerial, untracked)),
            );
            return getFinishedCrash(report)?.capturedDate ?? null;
        },
    };
};

export type ApiClient = ReturnType<typeof createApiClient>;
