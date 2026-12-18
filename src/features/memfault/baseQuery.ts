/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { inMain as auth } from '@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth';
import describeError from '@nordicsemiconductor/pc-nrfconnect-shared/src/logging/describeError';
import {
    type BaseQueryApi,
    type BaseQueryFn,
    type FetchArgs,
    fetchBaseQuery,
} from '@reduxjs/toolkit/query/react';

import { type RootState } from '../../app/store';
import { getAccessToken, setAccessToken } from './memfaultSlice';

const API_BASE = 'https://api.memfault.com/api/v0';
export const MYNORDIC_BASE = 'https://api.memfault.com/mynordic';

export interface ApiRequest
    extends Pick<FetchArgs, 'method' | 'headers' | 'body'> {
    url: string;
    auth: 'none' | 'idToken' | 'memfaultToken';
    errorMessage: string;
    errorName?: string;
    acceptedStatuses?: number[];
}

export interface ApiError {
    name: string;
    message: string;
    status?: number;
}

class RequestError extends Error {
    constructor(
        name: string,
        message: string,
        public status?: number,
    ) {
        super(message);
        this.name = name;
    }
}

export const toError = ({ name, message, status }: ApiError): Error => {
    const error = new RequestError(name, message, status);
    if (status === undefined) {
        // It was an exception, e.g. a TypeError. Their stack, which we log,
        // starts with the name.
        error.stack = error.stack?.replace(/^Error\b/, name);
    }
    return error;
};

const toApiError = (error: unknown): ApiError =>
    error instanceof Error
        ? {
              name: error.name,
              message: error.message,
              status: error instanceof RequestError ? error.status : undefined,
          }
        : { name: 'Error', message: describeError(error) };

// RTK Query returns only the string representation of exceptions
const parseException = (text: string) => {
    const [, name, message] = /^(\w+): ([^]*)$/.exec(text) ?? [];
    return name
        ? new RequestError(name, message)
        : new RequestError('Error', text);
};

const fetchQuery = fetchBaseQuery({ baseUrl: API_BASE });

const send = async (
    {
        auth: requestAuth,
        errorMessage,
        errorName = 'HttpError',
        acceptedStatuses = [],
        headers,
        ...request
    }: ApiRequest,
    token: string | undefined,
    api: BaseQueryApi,
): Promise<unknown> => {
    const { data, error } = await fetchQuery(
        {
            ...request,
            headers: {
                ...(headers as Record<string, string> | undefined),
                ...(requestAuth === 'none'
                    ? {}
                    : { Authorization: `Bearer ${token}` }),
            },
            validateStatus: ({ ok, status }) =>
                ok || acceptedStatuses.includes(status),
        },
        api,
        {},
    );

    if (error) {
        // RTK parses before it checks the status, so an error reply which is not
        // JSON, e.g. XML from the file storage, arrives as a PARSING_ERROR
        const status =
            error.status === 'PARSING_ERROR' && error.originalStatus >= 400
                ? error.originalStatus
                : error.status;

        throw typeof status === 'number'
            ? new RequestError(errorName, `${errorMessage} (${status})`, status)
            : parseException((error as { error: string }).error);
    }
    return data;
};

const sendWithIdToken = async (request: ApiRequest, api: BaseQueryApi) => {
    const idToken = await auth.getIdToken();
    if (!idToken.status) {
        throw new Error(idToken.error);
    }
    return send(request, idToken.data, api);
};

// Fetches a new Memfault access token. A failure here (incl. 401) is surfaced
// as an error — it does NOT end the users session. The session depends solely
// on the myNordic/Entra tokens (auth.getIdToken / the shared auth state).
const refreshMemfaultToken = async (api: BaseQueryApi) => {
    const reply = await sendWithIdToken(
        {
            url: `${MYNORDIC_BASE}/token`,
            method: 'POST',
            auth: 'idToken',
            errorMessage: 'Failed to obtain Memfault access token',
        },
        api,
    );
    const { access_token: accessToken } = reply as { access_token: string };

    api.dispatch(setAccessToken(accessToken));
    return accessToken;
};

// Uses the stored access token; on 401 refreshes and retries once.
const sendWithMemfaultToken = async (
    request: ApiRequest,
    api: BaseQueryApi,
) => {
    const token =
        getAccessToken(api.getState() as RootState) ||
        (await refreshMemfaultToken(api));

    try {
        return await send(request, token, api);
    } catch (e) {
        if (e instanceof RequestError && e.status === 401) {
            return send(request, await refreshMemfaultToken(api), api);
        }
        throw e;
    }
};

const sendWithAuth = (request: ApiRequest, api: BaseQueryApi) => {
    switch (request.auth) {
        case 'none':
            return send(request, undefined, api);
        case 'idToken':
            return sendWithIdToken(request, api);
        case 'memfaultToken':
            return sendWithMemfaultToken(request, api);
    }
};

export const baseQuery: BaseQueryFn<ApiRequest, unknown, ApiError> = async (
    request,
    api,
) => {
    try {
        return { data: await sendWithAuth(request, api) };
    } catch (e) {
        return { error: toApiError(e) };
    }
};
