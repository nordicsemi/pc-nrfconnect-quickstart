/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createApi } from '@reduxjs/toolkit/query/react';

import { baseQuery, MYNORDIC_BASE } from './baseQuery';
import { asThunk, mapCrash, projectsUrl, projectUrl } from './helpers';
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

// All endpoints are mutations, also those which only read. With queries,
// simultaneous requests for the same data do not all get their own reply.
// Using queries is a TODO in REFACTORING_NOTES.md.
export const memfaultApi = createApi({
    reducerPath: 'memfaultApi',
    baseQuery,
    endpoints: builder => ({
        provisionAccount: builder.mutation<unknown, NoArgument>({
            query: () => ({
                url: `${MYNORDIC_BASE}/me`,
                method: 'POST',
                auth: 'idToken',
            }),
        }),

        getOrganizations: builder.mutation<Organization[], NoArgument>({
            query: () => ({
                url: '/organizations',
                auth: 'memfaultToken',
            }),
            transformResponse: ({ data }: { data: Organization[] }) => data,
        }),

        getProjects: builder.mutation<Project[], string>({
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
            query: ({ uploadToken, softwareVersion, ...project }) => ({
                url: `${projectUrl(project)}/symbols`,
                method: 'POST',
                auth: 'memfaultToken',
                // Symbol file already exists — treat as success
                validateStatus: ({ ok, status }) => ok || status === 409,
                body: {
                    file: { token: uploadToken },
                    ...(softwareVersion?.version ||
                    softwareVersion?.softwareType
                        ? {
                              software_version: {
                                  version: softwareVersion.version,
                                  software_type: softwareVersion.softwareType,
                              },
                          }
                        : {}),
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

const { endpoints } = memfaultApi;

export const provisionAccount = asThunk(
    endpoints.provisionAccount,
    'Failed to obtain your Memfault account',
);
export const fetchOrganizations = asThunk(
    endpoints.getOrganizations,
    'Failed to fetch organizations',
);
export const fetchProjects = asThunk(
    endpoints.getProjects,
    'Failed to fetch projects',
);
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
