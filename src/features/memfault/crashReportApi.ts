/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createApi } from '@reduxjs/toolkit/query/react';

import { baseQuery } from './baseQuery';
import { mapCrash } from './helpers';
import { type CrashReportReply, type CrashReportResult } from './types';

// Crash reports need no sign-in. They have their own API, because clearing the
// `memfaultApi` at the end of a session would also stop polling for a crash.
export const crashReportApi = createApi({
    reducerPath: 'crashReportApi',
    baseQuery,
    endpoints: builder => ({
        getCrashReport: builder.query<CrashReportResult, string>({
            // An old reply must not be used as the baseline of the next visit
            keepUnusedDataFor: 0,
            query: deviceSerial => ({
                url: `/quickstart/crash-report?device_serial=${encodeURIComponent(deviceSerial)}`,
                auth: 'none',
                errorMessage: 'Failed to fetch crash report from the cloud',
            }),
            transformResponse: ({ status, crash }: CrashReportReply) => ({
                status,
                crash: crash ? mapCrash(crash) : null,
            }),
        }),
    }),
});

export const { useGetCrashReportQuery } = crashReportApi;
