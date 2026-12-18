/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { inMain as auth } from '@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth';
import {
    type BaseQueryApi,
    type BaseQueryFn,
    type FetchArgs,
    fetchBaseQuery,
    type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';

import { type RootState } from '../../app/store';
import {
    customError,
    describeFetchError,
    getHttpStatus,
    withErrorMessage,
} from './helpers';
import { getAccessToken, setAccessToken } from './memfaultSlice';
import { type AuthRequest, type Result } from './types';

const API_BASE = 'https://api.memfault.com/api/v0';
export const MYNORDIC_BASE = 'https://api.memfault.com/mynordic';

const fetchQuery = fetchBaseQuery({ baseUrl: API_BASE });

const sendWithToken = (
    request: FetchArgs,
    api: BaseQueryApi,
    token: string,
) => {
    const headers = {
        ...(request.headers as Record<string, string>),
        Authorization: `Bearer ${token}`,
    };
    return fetchQuery({ ...request, headers }, api, {});
};

const sendWithIdToken = async (request: FetchArgs, api: BaseQueryApi) => {
    const idToken = await auth.getIdToken();

    if (!idToken.status) return customError(idToken.error);

    return sendWithToken(request, api, idToken.data);
};

// Fetches a new Memfault access token. It does NOT end the user's session.
// The session depends solely on the myNordic/Entra tokens.
const refreshMemfaultToken = async (
    api: BaseQueryApi,
): Promise<Result<string>> => {
    const request = { url: `${MYNORDIC_BASE}/token`, method: 'POST' };
    const { data, error } = await sendWithIdToken(request, api);

    if (error) {
        const message = 'Failed to obtain Memfault access token';
        return customError(describeFetchError(message, error));
    }

    const { access_token: accessToken } = data as { access_token: string };
    api.dispatch(setAccessToken(accessToken));

    return { data: accessToken };
};

const refreshAndSend = async (request: FetchArgs, api: BaseQueryApi) => {
    const token = await refreshMemfaultToken(api);
    if (token.error) return token;

    return sendWithToken(request, api, token.data);
};

const sendWithMemfaultToken = async (request: FetchArgs, api: BaseQueryApi) => {
    const token = getAccessToken(api.getState() as RootState);

    if (!token) return refreshAndSend(request, api);

    const result = await sendWithToken(request, api, token);
    const isRejected = result.error && getHttpStatus(result.error) === 401;

    return isRejected ? refreshAndSend(request, api) : result;
};

const authQuery: BaseQueryFn<AuthRequest, unknown, FetchBaseQueryError> = (
    { auth: requestAuth, ...request },
    api,
) => {
    switch (requestAuth) {
        case 'none':
            return fetchQuery(request, api, {});
        case 'idToken':
            return sendWithIdToken(request, api);
        case 'memfaultToken':
            return sendWithMemfaultToken(request, api);
    }
};

export const baseQuery = withErrorMessage(authQuery);
