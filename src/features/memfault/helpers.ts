/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { type SerializedError } from '@reduxjs/toolkit';
import {
    type BaseQueryFn,
    type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';

import {
    type ApiRequest,
    type AuthRequest,
    type CrashReport,
    type CrashReportResult,
    type ProjectId,
    type RawCrash,
    type Result,
} from './types';

export const customError = (error: string): Result<never> => ({
    error: { status: 'CUSTOM_ERROR', error },
});

// RTK parses before it checks the status, so a reply which is not JSON, e.g. XML
// from the file storage, has its status in `originalStatus`
export const getHttpStatus = (error: FetchBaseQueryError) =>
    error.status === 'PARSING_ERROR' ? error.originalStatus : error.status;

export const describeFetchError = (
    message: string,
    error: FetchBaseQueryError,
) => {
    const status = getHttpStatus(error);

    return typeof status === 'number' && status >= 400
        ? `${message} (${status})`
        : `${message}: ${(error as { error: string }).error}`;
};

/**
 * Wraps a base query, so that its errors only consist of a message which tells
 * what failed. Nobody else needs to know the structure of RTK errors.
 *
 * @param {BaseQueryFn} query the base query to wrap
 * @returns {BaseQueryFn} a base query which needs an `errorMessage` per request
 */
export const withErrorMessage =
    (
        query: BaseQueryFn<AuthRequest, unknown, FetchBaseQueryError>,
    ): BaseQueryFn<ApiRequest, unknown, SerializedError> =>
    async ({ errorMessage, ...request }, api, options) => {
        try {
            const { data, error } = await query(request, api, options);

            return error
                ? {
                      error: {
                          message: describeFetchError(errorMessage, error),
                      },
                  }
                : { data };
        } catch (e) {
            return { error: { message: `${errorMessage}: ${e}` } };
        }
    };

export const projectsUrl = (orgSlug: string) =>
    `/organizations/${encodeURIComponent(orgSlug)}/projects`;

export const projectUrl = ({ orgSlug, projectSlug }: ProjectId) =>
    `${projectsUrl(orgSlug)}/${encodeURIComponent(projectSlug)}`;

export const mapCrash = ({
    captured_date: capturedDate,
    ...rest
}: RawCrash): CrashReport => ({ ...rest, capturedDate });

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

export const isNewerCrash = (crash: CrashReport, baseline: string | null) =>
    baseline === null || Date.parse(crash.capturedDate) > Date.parse(baseline);
