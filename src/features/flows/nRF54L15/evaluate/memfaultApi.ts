/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import describeError from '@nordicsemiconductor/pc-nrfconnect-shared/src/logging/describeError';
import { type AnyAction, type ThunkAction } from '@reduxjs/toolkit';
import { createApi } from '@reduxjs/toolkit/query/react';

import { type AppThunk, type RootState } from '../../../../app/store';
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

// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- This is how RTK Query declares endpoints without an argument
type NoArgument = void;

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
                errorMessage: 'Failed to obtain your Memfault account',
            }),
        }),

        getOrganizations: builder.mutation<Organization[], NoArgument>({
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

interface Endpoint<Arg, Result> {
    initiate: (
        arg: Arg,
        options: { track: boolean },
    ) => ThunkAction<
        { unwrap: () => Promise<Result>; abort: () => void },
        RootState,
        unknown,
        AnyAction
    >;
}

/**
 * Turns an endpoint into a thunk which returns the result or throws an `Error`
 *
 * @param {Endpoint} endpoint an endpoint of the API
 * @returns {Function} creates the thunk from the argument of the endpoint and
 * optionally a signal to abort the request
 */
const asThunk =
    <Arg, Result>(endpoint: Endpoint<Arg, Result>) =>
    (arg: Arg, signal?: AbortSignal): AppThunk<Promise<Result>> =>
    async dispatch => {
        signal?.throwIfAborted();

        // Untracked, so that the store does not keep the result
        const request = dispatch(endpoint.initiate(arg, { track: false }));
        const abort = () => request.abort();
        signal?.addEventListener('abort', abort, { once: true });
        try {
            return await request.unwrap();
        } catch (e) {
            // RTK Query throws plain objects
            throw toError(e as ApiError);
        } finally {
            signal?.removeEventListener('abort', abort);
        }
    };

const { endpoints } = memfaultApi;

export const provisionAccount = asThunk(endpoints.provisionAccount);
export const fetchOrganizations = asThunk(endpoints.getOrganizations);
export const fetchProjects = asThunk(endpoints.getProjects);
export const fetchProjectKey = asThunk(endpoints.getProjectKey);
export const postRegisterDevice = asThunk(endpoints.registerDevice);
export const requestSymbolUploadUrl = asThunk(endpoints.requestSymbolUploadUrl);
export const uploadSymbolBinary = asThunk(endpoints.uploadSymbolBinary);
export const finalizeSymbolFile = asThunk(endpoints.finalizeSymbolFile);
export const fetchCrashReport = asThunk(endpoints.getCrashReport);
