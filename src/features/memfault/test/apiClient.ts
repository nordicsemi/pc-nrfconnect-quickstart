/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import fs from 'node:fs';

import { createStore } from '../../../app/store';
import { crashReportApi } from '../crashReportApi';
import { getFinishedCrash } from '../helpers';
import { memfaultApi } from '../memfaultApi';
import { setAccessToken } from '../memfaultSlice';
import { type RegisterDeviceParams, type SoftwareVersion } from '../types';

const { endpoints } = memfaultApi;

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
            await dispatch(endpoints.provisionAccount.initiate()).unwrap();
            return dispatch(endpoints.getOrganizations.initiate()).unwrap();
        },

        // Each call sends a request
        getProjects: (orgSlug: string) =>
            dispatch(
                endpoints.getProjects.initiate(orgSlug, { forceRefetch: true }),
            ).unwrap(),

        getProjectKey: (orgSlug: string, projectSlug: string) =>
            dispatch(
                endpoints.getProjectKey.initiate({ orgSlug, projectSlug }),
            ).unwrap(),

        registerDevice: (
            orgSlug: string,
            projectSlug: string,
            params: RegisterDeviceParams,
        ) =>
            dispatch(
                endpoints.registerDevice.initiate({
                    orgSlug,
                    projectSlug,
                    ...params,
                }),
            ).unwrap(),

        uploadSymbols: async (
            orgSlug: string,
            projectSlug: string,
            elfPath: string,
            softwareVersion?: SoftwareVersion,
        ) => {
            const project = { orgSlug, projectSlug };
            const bytes = await fs.promises.readFile(elfPath);
            const { uploadUrl, uploadToken } = await dispatch(
                endpoints.requestSymbolUploadUrl.initiate(project),
            ).unwrap();
            await dispatch(
                endpoints.uploadSymbolBinary.initiate({ uploadUrl, bytes }),
            ).unwrap();
            await dispatch(
                endpoints.finalizeSymbolFile.initiate({
                    ...project,
                    uploadToken,
                    softwareVersion,
                }),
            ).unwrap();
        },

        // Returns the date of the newest finished crash
        getCrashBaseline: async (deviceSerial: string) => {
            const report = await dispatch(
                crashReportApi.endpoints.getCrashReport.initiate(deviceSerial),
            ).unwrap();
            return getFinishedCrash(report)?.capturedDate ?? null;
        },
    };
};

export type ApiClient = ReturnType<typeof createApiClient>;
