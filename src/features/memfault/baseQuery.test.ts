/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { type FetchBaseQueryError } from '@reduxjs/toolkit/query/react';

import { createStore } from '../../app/store';
import { baseQuery, MYNORDIC_BASE } from './baseQuery';
import { getAccessToken, setAccessToken } from './memfaultSlice';
import {
    conflict,
    emptySuccesses,
    failures,
    refreshFailures,
    unauthorized,
} from './test/failures';
import { inMain as auth, resetFakeAuth } from './test/fakeAuth';
import {
    deferred,
    type FakeServer,
    type Reply,
    startFakeServer,
    UPLOAD_URL,
} from './test/fakeServer';
import { type ApiRequest } from './types';

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('./test/fakeAuth'),
);

const memfaultRequest: ApiRequest = {
    url: '/organizations',
    auth: 'memfaultToken',
};
const idTokenRequest: ApiRequest = {
    url: `${MYNORDIC_BASE}/me`,
    method: 'POST',
    auth: 'idToken',
};
const openRequest: ApiRequest = {
    url: '/quickstart/crash-report?device_serial=SN1',
    auth: 'none',
};

let server: FakeServer;
let store: ReturnType<typeof createStore>;

beforeEach(() => {
    resetFakeAuth();
    server = startFakeServer();
    store = createStore();
});

afterEach(() => {
    server.stop();
    expect(server.unexpected).toEqual([]);
});

const run = (
    request: ApiRequest,
    signal = new AbortController().signal,
): Promise<{ data?: unknown; error?: FetchBaseQueryError }> =>
    Promise.resolve(
        baseQuery(
            request,
            {
                signal,
                abort: () => {},
                dispatch: store.dispatch,
                getState: store.getState,
                extra: undefined,
                endpoint: 'test',
                type: 'query',
            },
            {},
        ),
    );

const storedToken = () => getAccessToken(store.getState());
const authorizations = () =>
    server.requests.map(({ route, headers }) => [route, headers.authorization]);

describe('request', () => {
    it('is relative to the Memfault API', async () => {
        await run(openRequest);

        expect(server.requests[0].method).toBe('GET');
        expect(server.requests[0].url).toBe(
            'https://api.memfault.com/api/v0/quickstart/crash-report?device_serial=SN1',
        );
    });

    it('keeps absolute URLs unchanged', async () => {
        await run({
            url: UPLOAD_URL,
            method: 'PUT',
            auth: 'none',
        });

        expect(server.requests[0].url).toBe(UPLOAD_URL);
    });

    it('sends objects as JSON', async () => {
        store.dispatch(setAccessToken('stored'));
        await run({
            url: '/organizations/a/projects/b/upload',
            method: 'POST',
            auth: 'memfaultToken',
            body: {},
        });

        expect(server.requests[0].text).toBe('{}');
        expect(server.requests[0].headers['content-type']).toBe(
            'application/json',
        );
    });

    it('sends binary data unchanged, with its own headers', async () => {
        await run({
            url: UPLOAD_URL,
            method: 'PUT',
            auth: 'none',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: new Blob([new Uint8Array([0, 255, 10])]),
        });

        expect([...server.requests[0].bytes]).toEqual([0, 255, 10]);
        expect(server.requests[0].headers['content-type']).toBe(
            'application/octet-stream',
        );
    });
});

describe('reply', () => {
    it.each(['application/json', 'text/html', null])(
        'is parsed as JSON for the content type %s',
        async contentType => {
            server.reply('crashReport', { body: '{"a":1}', contentType });

            expect((await run(openRequest)).data).toEqual({ a: 1 });
        },
    );

    it.each(emptySuccesses)('succeeds on %s', async (_, reply) => {
        server.reply('provision', reply);

        expect((await run(idTokenRequest)).error).toBeUndefined();
    });

    it('fails if it is not JSON', async () => {
        server.reply('crashReport', { body: '<html>' });

        expect((await run(openRequest)).error?.status).toBe('PARSING_ERROR');
    });
});

describe('failure', () => {
    it.each([...failures, conflict, unauthorized])(
        'is returned for %s',
        async (_, reply) => {
            server.reply('crashReport', reply);

            const { error } = await run(openRequest);

            if (reply instanceof Error) {
                expect(error).toEqual({
                    status: 'FETCH_ERROR',
                    error: `TypeError: ${reply.message}`,
                });
            } else {
                expect(error).toHaveProperty(
                    error?.status === 'PARSING_ERROR'
                        ? 'originalStatus'
                        : 'status',
                    reply.status,
                );
            }
            expect(server.requests).toHaveLength(1);
        },
    );

    it('contains the reply of the server', async () => {
        const body = { error: { message: 'Details from the server' } };
        server.reply('crashReport', { status: 400, body });

        expect((await run(openRequest)).error).toEqual({
            status: 400,
            data: body,
        });
    });

    it('is returned if the request is aborted', async () => {
        server.reply('crashReport', deferred<Reply>().promise);
        const controller = new AbortController();
        const result = run(openRequest, controller.signal);
        controller.abort();

        expect((await result).error).toEqual({
            status: 'FETCH_ERROR',
            error: expect.stringContaining('AbortError'),
        });
    });
});

describe('no authentication', () => {
    it('sends no token, even if there is one', async () => {
        store.dispatch(setAccessToken('stored'));
        await run(openRequest);

        expect(authorizations()).toEqual([['crashReport', undefined]]);
        expect(auth.getIdToken).not.toHaveBeenCalled();
    });
});

describe('ID token', () => {
    it('is sent', async () => {
        await run(idTokenRequest);

        expect(authorizations()).toEqual([['provision', 'Bearer id-token']]);
    });

    it('is not refreshed on a 401', async () => {
        server.reply('provision', { status: 401 });

        expect((await run(idTokenRequest)).error?.status).toBe(401);
        expect(server.requests).toHaveLength(1);
    });

    it('leads to an error if it is missing', async () => {
        auth.getIdToken.mockResolvedValue({
            status: false,
            error: 'No session',
        });

        expect((await run(idTokenRequest)).error).toEqual({
            status: 'CUSTOM_ERROR',
            error: 'No session',
        });
        expect((await run(memfaultRequest)).error).toEqual({
            status: 'CUSTOM_ERROR',
            error: 'Failed to obtain Memfault access token: No session',
        });
        expect(server.requests).toHaveLength(0);
    });
});

describe('Memfault token', () => {
    it('is taken from the store', async () => {
        store.dispatch(setAccessToken('stored'));
        await run(memfaultRequest);

        expect(authorizations()).toEqual([['organizations', 'Bearer stored']]);
    });

    it('is fetched and stored if there is none', async () => {
        await run(memfaultRequest);
        await run(memfaultRequest);

        expect(authorizations()).toEqual([
            ['token', 'Bearer id-token'],
            ['organizations', 'Bearer fresh-token'],
            ['organizations', 'Bearer fresh-token'],
        ]);
        expect(storedToken()).toBe('fresh-token');
    });

    it('is refreshed once on a 401', async () => {
        store.dispatch(setAccessToken('stored'));
        server.reply('organizations', { status: 401 }, { body: { data: [] } });

        expect((await run(memfaultRequest)).data).toEqual({ data: [] });
        expect(authorizations()).toEqual([
            ['organizations', 'Bearer stored'],
            ['token', 'Bearer id-token'],
            ['organizations', 'Bearer fresh-token'],
        ]);
        expect(storedToken()).toBe('fresh-token');
    });

    it('is refreshed on a 401 which is not JSON', async () => {
        store.dispatch(setAccessToken('stored'));
        server.reply(
            'organizations',
            { status: 401, body: '<html>' },
            { body: { data: [] } },
        );

        expect((await run(memfaultRequest)).data).toEqual({ data: [] });
        expect(storedToken()).toBe('fresh-token');
    });

    it('is not refreshed if it was just fetched', async () => {
        server.reply('organizations', { status: 401 });

        expect((await run(memfaultRequest)).error?.status).toBe(401);
        expect(server.routes()).toEqual(['token', 'organizations']);
    });

    it.each([403, 500])('is not refreshed on a %i', async status => {
        store.dispatch(setAccessToken('stored'));
        server.reply('organizations', { status });

        expect((await run(memfaultRequest)).error?.status).toBe(status);
        expect(server.routes()).toEqual(['organizations']);
    });

    it('is not refreshed a second time', async () => {
        store.dispatch(setAccessToken('stored'));
        server.reply('organizations', { status: 401 });

        expect((await run(memfaultRequest)).error?.status).toBe(401);
        expect(server.requestsTo('organizations')).toHaveLength(2);
        expect(server.requestsTo('token')).toHaveLength(1);
    });

    it.each([
        ...refreshFailures,
        ['a web page', { body: '<html>' }, 'JSON'] as const,
    ])(
        'leads to an error if it cannot be refreshed: %s',
        async (_, reply, detail) => {
            store.dispatch(setAccessToken('stored'));
            server.reply('organizations', { status: 401 });
            server.reply('token', reply);

            expect((await run(memfaultRequest)).error).toEqual({
                status: 'CUSTOM_ERROR',
                error: expect.stringContaining(detail),
            });
            expect(server.requestsTo('organizations')).toHaveLength(1);
            expect(server.requestsTo('token')).toHaveLength(1);
            expect(storedToken()).toBe('stored');
        },
    );

    // Documents the current behaviour, see REFACTORING_NOTES.md
    it('is used even if the reply contains none', async () => {
        server.reply('token', { body: { expires_in: 3600 } });
        await run(memfaultRequest);

        expect(authorizations().at(-1)).toEqual([
            'organizations',
            'Bearer undefined',
        ]);
    });
});
