/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import describeError from '@nordicsemiconductor/pc-nrfconnect-shared/src/logging/describeError';
import { createApi } from '@reduxjs/toolkit/query/react';

import {
    type ApiError,
    asObject,
    baseQuery,
    MYNORDIC_BASE,
    toError,
} from './baseQuery';
import {
    type CrashFrame,
    type CrashReport,
    type Organization,
    type Project,
    type RegisterDeviceParams,
    type SoftwareVersion,
    type SymbolUploadUrl,
} from './types';

interface ProjectId {
    orgSlug: string;
    projectSlug: string;
}

interface RawCrash {
    reason: string;
    title: string;
    captured_date: string;
    frames: CrashFrame[];
}

interface CrashReportReply {
    status: 'waiting' | 'processing' | 'processed' | 'symbolicated';
    crash: RawCrash | null;
}

interface CrashReportResult {
    status: CrashReportReply['status'];
    crash: CrashReport | null;
}

const CRASH_REPORT_ERROR = 'Failed to fetch crash report from the cloud';

const projectsUrl = (orgSlug: string) =>
    `/organizations/${encodeURIComponent(orgSlug)}/projects`;

const projectUrl = ({ orgSlug, projectSlug }: ProjectId) =>
    `${projectsUrl(orgSlug)}/${encodeURIComponent(projectSlug)}`;

const mapCrash = ({
    captured_date: capturedDate,
    ...rest
}: RawCrash): CrashReport => ({ ...rest, capturedDate });

// Always pass this to `initiate`, so that the store does not keep the results
export const untracked = { track: false };

// All endpoints are mutations, also those which only read. With queries,
// simultaneous requests for the same data do not all get their own reply.
// Using queries is a TODO in REFACTORING_NOTES.md.
export const memfaultApi = createApi({
    reducerPath: 'memfaultApi',
    baseQuery,
    endpoints: builder => ({
        provisionAccount: builder.mutation<unknown, undefined>({
            query: () => ({
                url: `${MYNORDIC_BASE}/me`,
                method: 'POST',
                auth: 'idToken',
                errorMessage: 'Failed to obtain your Memfault account',
            }),
        }),

        getOrganizations: builder.mutation<Organization[], undefined>({
            query: () => ({
                url: '/organizations',
                auth: 'memfaultToken',
                errorMessage: 'Failed to fetch organizations',
                needsReply: true,
            }),
            transformResponse: (reply: unknown) => {
                const { data } = asObject<{ data: Organization[] }>(reply);
                return data;
            },
        }),

        getProjects: builder.mutation<Project[], string>({
            query: orgSlug => ({
                url: projectsUrl(orgSlug),
                auth: 'memfaultToken',
                errorMessage: 'Failed to fetch projects',
                needsReply: true,
            }),
            transformResponse: (reply: unknown) => {
                const { data } = asObject<{ data: Project[] }>(reply);
                return data;
            },
        }),

        getProjectKey: builder.mutation<string, ProjectId>({
            queryFn: async (project, _api, _options, fetch) => {
                const reply = await fetch({
                    url: `${projectUrl(project)}/data-routes`,
                    auth: 'memfaultToken',
                    errorMessage: 'Failed to fetch project key',
                    needsReply: true,
                });
                if (reply.error) {
                    return { error: reply.error };
                }

                const { data } = asObject<{ data: { token: string }[] }>(
                    reply.data,
                );
                const token = data[0]?.token;
                return token
                    ? { data: token }
                    : {
                          error: {
                              name: 'Error',
                              message: 'No project key found for this project',
                          },
                      };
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
                errorMessage: 'Device registration failed',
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
                errorMessage: 'Failed to request upload URL',
                needsReply: true,
                body: {},
            }),
            transformResponse: (reply: unknown) => {
                const {
                    data: { upload_url: uploadUrl, token: uploadToken },
                } = asObject<{ data: { upload_url: string; token: string } }>(
                    reply,
                );
                return { uploadUrl, uploadToken };
            },
        }),

        uploadSymbolBinary: builder.mutation<
            unknown,
            { uploadUrl: string; bytes: Uint8Array }
        >({
            query: ({ uploadUrl, bytes }) => ({
                url: uploadUrl,
                method: 'PUT',
                auth: 'none',
                errorName: 'Error',
                errorMessage: 'Failed to upload symbol file',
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
                errorMessage: 'Failed to finalize symbol file',
                // Symbol file already exists — treat as success
                acceptedStatuses: [409],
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
            queryFn: async (deviceSerial, _api, _options, fetch) => {
                const fail = (error: ApiError) => ({
                    error:
                        error.name === 'AbortError'
                            ? error
                            : {
                                  name: 'Error',
                                  message: `${CRASH_REPORT_ERROR}. ${describeError(toError(error))}`,
                              },
                });

                const reply = await fetch({
                    url: `/quickstart/crash-report?device_serial=${encodeURIComponent(deviceSerial)}`,
                    auth: 'none',
                    errorName: 'Error',
                    errorMessage: CRASH_REPORT_ERROR,
                    needsReply: true,
                });
                if (reply.error) {
                    return fail(reply.error);
                }

                try {
                    const { status, crash } = asObject<CrashReportReply>(
                        reply.data,
                    );
                    return {
                        data: { status, crash: crash ? mapCrash(crash) : null },
                    };
                } catch (e) {
                    return fail(e as Error);
                }
            },
        }),
    }),
});

/**
 * Returns the crash, if the cloud has finished processing it
 *
 * @param {CrashReportResult} report the report from the cloud
 * @returns {CrashReport | null} the crash or null
 */
export const getFinishedCrash = ({
    status,
    crash,
}: CrashReportResult): CrashReport | null =>
    status === 'processed' || status === 'symbolicated' ? crash : null;

/**
 * Waits for the result of a request. Failures are thrown as an `Error`, because
 * RTK Query itself throws plain objects.
 *
 * @param {object} request what dispatching `initiate` returned
 * @returns {Promise} the result
 */
export const resultOf = async <T>(request: {
    unwrap: () => Promise<T>;
}): Promise<T> => {
    try {
        return await request.unwrap();
    } catch (e) {
        throw toError(e as ApiError);
    }
};
