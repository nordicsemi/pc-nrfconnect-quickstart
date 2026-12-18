/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createApi } from '@reduxjs/toolkit/query/react';

import { type AppThunk } from '../../app/store';
import { baseQuery, MYNORDIC_BASE } from './baseQuery';
import { asThunk, mapCrash, projectsUrl, projectUrl } from './helpers';
import { resetMemfault } from './memfaultSlice';
import {
    type CrashReportReply,
    type CrashReportResult,
    type NoArgument,
    type Organization,
    type Project,
    type ProjectId,
    type RegisterDeviceParams,
    type SoftwareVersion,
    type SymbolUploadUrl,
} from './types';

// `getProjectKey` and `getCrashReport` only read, but are mutations, because
// each call needs its own, fresh reply. Queries share and cache replies.
export const memfaultApi = createApi({
    reducerPath: 'memfaultApi',
    baseQuery,
    endpoints: builder => ({
        // A query although it is a POST: it only makes sure that the account
        // exists, so it can be repeated, and the other queries can wait for it
        provisionAccount: builder.query<unknown, NoArgument>({
            query: () => ({
                url: `${MYNORDIC_BASE}/me`,
                method: 'POST',
                auth: 'idToken',
            }),
        }),

        getOrganizations: builder.query<Organization[], NoArgument>({
            query: () => ({
                url: '/organizations',
                auth: 'memfaultToken',
            }),
            transformResponse: ({ data }: { data: Organization[] }) => data,
        }),

        getProjects: builder.query<Project[], string>({
            query: orgSlug => ({
                url: projectsUrl(orgSlug),
                auth: 'memfaultToken',
            }),
            transformResponse: ({ data }: { data: Project[] }) => data,
        }),

        getProjectKey: builder.mutation<string, ProjectId>({
            // A queryFn, because a successful reply without a key is an error
            queryFn: async (project, _api, _options, fetch) => {
                const reply = await fetch({
                    url: `${projectUrl(project)}/data-routes`,
                    auth: 'memfaultToken',
                });
                if (reply.error) {
                    return { error: reply.error };
                }

                const { data } = reply.data as { data: { token: string }[] };
                const token = data[0]?.token;

                if (!token) {
                    return {
                        error: {
                            status: 'CUSTOM_ERROR',
                            error: 'No project key found for this project',
                        },
                    };
                }

                return { data: token };
            },
        }),

        registerDevice: builder.mutation<
            unknown,
            ProjectId & RegisterDeviceParams
        >({
            query: ({
                deviceSerial,
                hardwareVersion,
                nickname,
                ...project
            }) => ({
                url: `${projectUrl(project)}/quickstart/register-device`,
                method: 'POST',
                auth: 'memfaultToken',
                body: {
                    device_serial: deviceSerial,
                    hardware_version: hardwareVersion,
                    ...(nickname ? { nickname } : {}),
                },
            }),
        }),

        requestSymbolUploadUrl: builder.mutation<SymbolUploadUrl, ProjectId>({
            query: project => ({
                url: `${projectUrl(project)}/upload`,
                method: 'POST',
                auth: 'memfaultToken',
                body: {},
            }),
            transformResponse: ({
                data,
            }: {
                data: { upload_url: string; token: string };
            }) => ({ uploadUrl: data.upload_url, uploadToken: data.token }),
        }),

        uploadSymbolBinary: builder.mutation<
            unknown,
            { uploadUrl: string; bytes: Uint8Array }
        >({
            query: ({ uploadUrl, bytes }) => ({
                url: uploadUrl,
                method: 'PUT',
                auth: 'none',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: new Blob([new Uint8Array(bytes)]),
            }),
        }),

        finalizeSymbolFile: builder.mutation<
            unknown,
            ProjectId & {
                uploadToken: string;
                softwareVersion?: SoftwareVersion;
            }
        >({
            query: ({
                uploadToken,
                softwareVersion: { version, softwareType } = {},
                ...project
            }) => ({
                url: `${projectUrl(project)}/symbols`,
                method: 'POST',
                auth: 'memfaultToken',
                // Symbol file already exists — treat as success
                validateStatus: ({ ok, status }) => ok || status === 409,
                body: {
                    file: { token: uploadToken },
                    // Not sent if undefined
                    software_version:
                        version || softwareType
                            ? { version, software_type: softwareType }
                            : undefined,
                },
            }),
        }),

        getCrashReport: builder.mutation<CrashReportResult, string>({
            query: deviceSerial => ({
                url: `/quickstart/crash-report?device_serial=${encodeURIComponent(deviceSerial)}`,
                auth: 'none',
            }),
            transformResponse: ({ status, crash }: CrashReportReply) => ({
                status,
                crash: crash ? mapCrash(crash) : null,
            }),
        }),
    }),
});

export const {
    useProvisionAccountQuery,
    useGetOrganizationsQuery,
    useGetProjectsQuery,
} = memfaultApi;

// Also clears the cache, so that the next user does not see the data of this one
export const endMemfaultSession = (): AppThunk => dispatch => {
    dispatch(resetMemfault());
    dispatch(memfaultApi.util.resetApiState());
};

const { endpoints } = memfaultApi;

export const fetchProjectKey = asThunk(
    endpoints.getProjectKey,
    'Failed to fetch project key',
);
export const postRegisterDevice = asThunk(
    endpoints.registerDevice,
    'Device registration failed',
);
export const requestSymbolUploadUrl = asThunk(
    endpoints.requestSymbolUploadUrl,
    'Failed to request upload URL',
);
export const uploadSymbolBinary = asThunk(
    endpoints.uploadSymbolBinary,
    'Failed to upload symbol file',
);
export const finalizeSymbolFile = asThunk(
    endpoints.finalizeSymbolFile,
    'Failed to finalize symbol file',
);
export const fetchCrashReport = asThunk(
    endpoints.getCrashReport,
    'Failed to fetch crash report from the cloud',
);
