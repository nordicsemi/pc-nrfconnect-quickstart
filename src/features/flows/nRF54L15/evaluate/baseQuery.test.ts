/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createStore } from '../../../../app/store';
import {
    type ApiError,
    type ApiRequest,
    baseQuery,
    MYNORDIC_BASE,
    toError,
} from './baseQuery';
import { getMemfault, setAccessToken } from './cloudEvaluateSlice';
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

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('./test/fakeAuth'),
);

const MESSAGE = 'Request failed';

const memfaultRequest: ApiRequest = {
    url: '/organizations',
    auth: 'memfaultToken',
    errorMessage: MESSAGE,
    needsReply: true,
};
const idTokenRequest: ApiRequest = {
    url: `${MYNORDIC_BASE}/me`,
    method: 'POST',
    auth: 'idToken',
    errorMessage: MESSAGE,
};
const openRequest: ApiRequest = {
    url: '/quickstart/crash-report?device_serial=SN1',
    auth: 'none',
    errorMessage: MESSAGE,
    needsReply: true,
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
): Promise<{ data?: unknown; error?: ApiError }> =>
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

const storedToken = () => getMemfault(store.getState()).accessToken;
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
            errorMessage: MESSAGE,
        });

        expect(server.requests[0].url).toBe(UPLOAD_URL);
    });

    it('sends objects as JSON', async () => {
        store.dispatch(setAccessToken('stored'));
        await run({
            url: '/organizations/a/projects/b/upload',
            method: 'POST',
            auth: 'memfaultToken',
            errorMessage: MESSAGE,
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
            errorMessage: MESSAGE,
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
    it('is returned completely', async () => {
        const body = { status: 'waiting', crash: null };
        server.reply('crashReport', { body });

        expect(await run(openRequest)).toEqual({ data: body });
    });

    it.each([
        'application/json',
        'application/json; charset=utf-8',
        'application/problem+json',
        'Application/JSON',
        null,
    ])('may have the content type %s', async contentType => {
        server.reply('crashReport', { body: '{"a":1}', contentType });

        expect(await run(openRequest)).toEqual({ data: { a: 1 } });
    });

    it.each(['text/plain', 'text/html', 'application/jsonp'])(
        'is a text for the content type %s',
        async contentType => {
            server.reply('crashReport', { body: '{"a":1}', contentType });

            expect(await run(openRequest)).toEqual({ data: '{"a":1}' });
        },
    );

    it.each(emptySuccesses)(
        'succeeds on %s if it is not needed',
        async (_, reply) => {
            server.reply('provision', reply);

            expect(await run(idTokenRequest)).toEqual({ data: null });
        },
    );

    it('fails on an empty body without content type if it is needed', async () => {
        server.reply('crashReport', { status: 200 });

        expect((await run(openRequest)).error?.name).toBe('SyntaxError');
    });

    it.each(['application/json', null])(
        'fails on invalid JSON with the content type %s',
        async contentType => {
            server.reply('crashReport', { body: '<html>', contentType });

            expect((await run(openRequest)).error?.name).toBe('SyntaxError');
        },
    );

    it('may have any content type if it is not needed', async () => {
        server.reply('provision', { body: '<html>' });

        expect((await run(idTokenRequest)).error).toBeUndefined();
    });

    it.each([[{}], [{ data: null }], [{ data: [] }], [null]])(
        'is not checked for its content: %j',
        async body => {
            server.reply('crashReport', { body });

            expect(await run(openRequest)).toEqual({ data: body });
        },
    );
});

describe('failure', () => {
    it.each([...failures, conflict, unauthorized])(
        'is returned for %s',
        async (_, reply) => {
            server.reply('crashReport', reply);

            expect(await run(openRequest)).toEqual({
                error:
                    reply instanceof Error
                        ? { name: 'TypeError', message: reply.message }
                        : {
                              name: 'HttpError',
                              status: reply.status,
                              message: `${MESSAGE} (${reply.status})`,
                          },
            });
            expect(server.requests).toHaveLength(1);
        },
    );

    it('can be accepted for certain statuses', async () => {
        const request = { ...idTokenRequest, acceptedStatuses: [409] };

        server.reply('provision', { status: 409 });
        expect((await run(request)).error).toBeUndefined();

        server.reply('provision', { status: 400 });
        expect((await run(request)).error?.status).toBe(400);
    });

    it('can have another name', async () => {
        server.reply('crashReport', { status: 500 });

        expect(await run({ ...openRequest, errorName: 'Error' })).toEqual({
            error: { name: 'Error', status: 500, message: `${MESSAGE} (500)` },
        });
    });

    it('can be an exception without a name', async () => {
        jest.spyOn(global, 'fetch').mockRejectedValue('No connection');

        expect(await run(openRequest)).toEqual({
            error: { name: 'Error', message: 'No connection' },
        });
    });

    it('can be turned into an Error', () => {
        const error = toError({
            name: 'HttpError',
            message: 'Failure (401)',
            status: 401,
        });

        expect(error).toBeInstanceOf(Error);
        expect(String(error)).toBe('HttpError: Failure (401)');
        expect(error).toHaveProperty('status', 401);
    });

    it('has a stack which starts with the name of the exception', () => {
        const { stack } = toError({ name: 'TypeError', message: 'x' });

        expect(stack?.split('\n')[0]).toBe('TypeError: x');
    });

    it('is returned if the request is aborted', async () => {
        server.reply('crashReport', deferred<Reply>().promise);
        const controller = new AbortController();
        const result = run(openRequest, controller.signal);
        controller.abort();

        expect((await result).error?.name).toBe('AbortError');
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

    it.each([
        [
            'is missing',
            () =>
                auth.getIdToken.mockResolvedValue({
                    status: false,
                    error: 'No session',
                }),
        ],
        [
            'cannot be fetched',
            () => auth.getIdToken.mockRejectedValue(new Error('No session')),
        ],
        [
            'cannot be fetched for an unknown reason',
            () => auth.getIdToken.mockRejectedValue('No session'),
        ],
    ])('leads to an error if it %s', async (_, prepare) => {
        prepare();

        expect((await run(idTokenRequest)).error?.message).toContain(
            'No session',
        );
        expect((await run(memfaultRequest)).error?.message).toContain(
            'No session',
        );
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

        expect(await run(memfaultRequest)).toEqual({ data: { data: [] } });
        expect(authorizations()).toEqual([
            ['organizations', 'Bearer stored'],
            ['token', 'Bearer id-token'],
            ['organizations', 'Bearer fresh-token'],
        ]);
        expect(storedToken()).toBe('fresh-token');
    });

    it('is refreshed even if it was just fetched', async () => {
        server.reply('organizations', { status: 401 }, { body: { data: [] } });

        expect((await run(memfaultRequest)).error).toBeUndefined();
        expect(server.requestsTo('token')).toHaveLength(2);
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

        expect(await run(memfaultRequest)).toEqual({
            error: {
                name: 'HttpError',
                status: 401,
                message: `${MESSAGE} (401)`,
            },
        });
        expect(server.requestsTo('organizations')).toHaveLength(2);
        expect(server.requestsTo('token')).toHaveLength(1);
    });

    it.each([
        ...refreshFailures,
        ['an empty body', { status: 200 }, 'JSON'] as const,
        ['a text', { body: '<html>' }, 'received text'] as const,
    ])(
        'leads to an error if it cannot be refreshed: %s',
        async (_, reply, detail) => {
            store.dispatch(setAccessToken('stored'));
            server.reply('organizations', { status: 401 });
            server.reply('token', reply);

            expect((await run(memfaultRequest)).error?.message).toContain(
                detail,
            );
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
