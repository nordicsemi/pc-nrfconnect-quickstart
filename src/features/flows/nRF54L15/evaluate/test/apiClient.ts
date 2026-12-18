/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { inMain as auth } from '@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth';
import fs from 'fs';

import { createStore } from '../../../../../app/store';
import {
    fetchCrashBaseline,
    fetchOrganizations,
    fetchProjectKey,
    fetchProjects,
    finalizeSymbolFile,
    postRegisterDevice,
    provisionMyNordicAccount,
    requestSymbolUploadUrl,
    uploadSymbolBinary,
} from '../api';
import { withMemfaultToken } from '../authEffects';
import { setAccessToken } from '../cloudEvaluateSlice';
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
            const idToken = await auth.getIdToken();
            if (!idToken.status) {
                throw new Error(idToken.error);
            }
            await provisionMyNordicAccount(idToken.data);
            return dispatch(withMemfaultToken(t => fetchOrganizations(t)));
        },

        getProjects: (orgSlug: string) =>
            dispatch(withMemfaultToken(t => fetchProjects(t, orgSlug))),

        getProjectKey: (orgSlug: string, projectSlug: string) =>
            dispatch(
                withMemfaultToken(t =>
                    fetchProjectKey(t, orgSlug, projectSlug),
                ),
            ),

        registerDevice: (
            orgSlug: string,
            projectSlug: string,
            params: RegisterDeviceParams,
        ) =>
            dispatch(
                withMemfaultToken(t =>
                    postRegisterDevice(t, orgSlug, projectSlug, params),
                ),
            ),

        uploadSymbols: async (
            orgSlug: string,
            projectSlug: string,
            elfPath: string,
            softwareVersion?: SoftwareVersion,
        ) => {
            const bytes = await fs.promises.readFile(elfPath);
            const { uploadUrl, uploadToken } = await dispatch(
                withMemfaultToken(t =>
                    requestSymbolUploadUrl(t, orgSlug, projectSlug),
                ),
            );
            await uploadSymbolBinary(uploadUrl, bytes);
            await dispatch(
                withMemfaultToken(t =>
                    finalizeSymbolFile(
                        t,
                        orgSlug,
                        projectSlug,
                        uploadToken,
                        softwareVersion,
                    ),
                ),
            );
        },

        // Returns the date of the newest finished crash
        getCrashBaseline: (deviceSerial: string) =>
            fetchCrashBaseline(deviceSerial, new AbortController().signal),
    };
};

export type ApiClient = ReturnType<typeof createApiClient>;
