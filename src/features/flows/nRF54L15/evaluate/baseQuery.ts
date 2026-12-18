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

import { type RootState } from '../../../../app/store';
import { getMemfault, setAccessToken } from './cloudEvaluateSlice';

const API_BASE = 'https://api.memfault.com/api/v0';
export const MYNORDIC_BASE = 'https://api.memfault.com/mynordic';

export interface ApiRequest
    extends Pick<FetchArgs, 'method' | 'headers' | 'body'> {
    /** Relative to the Memfault API, unless it is an absolute URL. */
    url: string;
    auth: 'none' | 'idToken' | 'memfaultToken';
    /** The error for an unsuccessful status, which is added to the message. */
    errorMessage: string;
    errorName?: string;
    /** Error statuses which count as success. */
    acceptedStatuses?: number[];
    /**
     * If true, the reply is parsed according to its content type, so it may be
     * an object or a text. If false, the reply is ignored.
     */
    needsReply?: boolean;
}

/** A plain object, because errors in the store should be serializable. */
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

const JSON_CONTENT_TYPE = /^application\/([\w.-]+\+)?json\b/i;

// Without a content type the reply is treated as JSON
const parseByContentType = async (response: Response): Promise<unknown> => {
    const contentType = response.headers.get('Content-Type');
    const text = await response.text();
    return !contentType || JSON_CONTENT_TYPE.test(contentType)
        ? JSON.parse(text)
        : text;
};

/**
 * For requests which cannot do anything with a text
 *
 * @param {unknown} reply the reply as returned by the base query
 * @returns {object} the same reply
 */
export const asObject = <T>(reply: unknown): T => {
    if (typeof reply === 'string') {
        throw new Error('Expected an object, but received text');
    }
    return reply as T;
};

const fetchQuery = fetchBaseQuery({ baseUrl: API_BASE });

const send = async (
    {
        auth: requestAuth,
        errorMessage,
        errorName = 'HttpError',
        acceptedStatuses = [],
        needsReply = false,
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
            // Must be set here, RTK 1.9.3 ignores it as a global option
            responseHandler: response =>
                needsReply && response.ok
                    ? parseByContentType(response)
                    : Promise.resolve(null),
            validateStatus: ({ ok, status }) =>
                ok || acceptedStatuses.includes(status),
        },
        api,
        {},
    );

    if (error) {
        throw typeof error.status === 'number'
            ? new RequestError(
                  errorName,
                  `${errorMessage} (${error.status})`,
                  error.status,
              )
            : parseException(error.error);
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
            needsReply: true,
        },
        api,
    );
    const { access_token: accessToken } = asObject<{ access_token: string }>(
        reply,
    );

    api.dispatch(setAccessToken(accessToken));
    return accessToken;
};

// Uses the stored access token; on 401 refreshes and retries once.
const sendWithMemfaultToken = async (
    request: ApiRequest,
    api: BaseQueryApi,
) => {
    const token =
        getMemfault(api.getState() as RootState).accessToken ||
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
