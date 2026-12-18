/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { type SerializedError } from '@reduxjs/toolkit';
import { type FetchBaseQueryError } from '@reduxjs/toolkit/query/react';

import { type AppThunk } from '../../app/store';
import {
    type CrashReport,
    type CrashReportResult,
    type Endpoint,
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

// RTK Query throws plain objects, but logging and telemetry need an `Error`
export const toError = (
    message: string,
    error: FetchBaseQueryError | SerializedError,
) => {
    if ('status' in error) {
        return new Error(describeFetchError(message, error));
    }

    const { name, message: cause } = error as SerializedError;

    return name === 'AbortError'
        ? new DOMException(cause, name)
        : new Error(`${message}: ${name}: ${cause}`);
};

/**
 * Turns an endpoint into a thunk which returns the result or throws an `Error`
 *
 * @param {Endpoint} endpoint an endpoint of the API
 * @param {string} errorMessage what failed, if the request fails
 * @returns {Function} creates the thunk from the argument of the endpoint and
 * optionally a signal to abort the request
 */
export const asThunk =
    <Arg, Data>(endpoint: Endpoint<Arg, Data>, errorMessage: string) =>
    (arg: Arg, signal?: AbortSignal): AppThunk<Promise<Data>> =>
    async dispatch => {
        signal?.throwIfAborted();

        // Untracked, so that the store does not keep the result
        const request = dispatch(endpoint.initiate(arg, { track: false }));
        const abort = () => request.abort();
        signal?.addEventListener('abort', abort, { once: true });
        try {
            return await request.unwrap();
        } catch (e) {
            throw toError(
                errorMessage,
                e as FetchBaseQueryError | SerializedError,
            );
        } finally {
            signal?.removeEventListener('abort', abort);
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
