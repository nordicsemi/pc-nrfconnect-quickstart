/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createStore } from '../../app/store';
import {
    fetchCrashReport,
    fetchOrganizations,
    fetchProjectKey,
    fetchProjects,
    getFinishedCrash,
    requestSymbolUploadUrl,
    uploadSymbolBinary,
} from './memfaultApi';
import { setAccessToken } from './memfaultSlice';
import { exactFailures } from './test/failures';
import { resetFakeAuth } from './test/fakeAuth';
import {
    deferred,
    type FakeServer,
    org,
    type Reply,
    startFakeServer,
    UPLOAD_URL,
} from './test/fakeServer';

// What the requests look like and how they handle all kinds of replies is
// tested in api.test.ts. This file tests what is specific to RTK Query.

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('./test/fakeAuth'),
);

const project = { orgSlug: 'org-a', projectSlug: 'project-a' };
const CRASH_REPORT_ERROR = 'Failed to fetch crash report from the cloud';

let server: FakeServer;
let store: ReturnType<typeof createStore>;

beforeEach(() => {
    resetFakeAuth();
    server = startFakeServer();
    store = createStore();
    store.dispatch(setAccessToken('stored-token'));
});

afterEach(() => {
    server.stop();
    jest.restoreAllMocks();
    expect(server.unexpected).toEqual([]);
});

const getOrganizations = () => store.dispatch(fetchOrganizations());
const getCrashReport = (signal?: AbortSignal) =>
    store.dispatch(fetchCrashReport('SN1', signal));
const upload = () =>
    store.dispatch(
        uploadSymbolBinary({
            uploadUrl: UPLOAD_URL,
            bytes: new Uint8Array([1, 2]),
        }),
    );

const errorOf = async (request: Promise<unknown>) => {
    const error = await request.catch(e => e);
    expect(error).toBeInstanceOf(Error);
    return String(error);
};

const dataRequests = [
    ['organizations', getOrganizations, { data: [] }],
    ['projects', () => store.dispatch(fetchProjects('org-a')), { data: [] }],
    [
        'projectKey',
        () => store.dispatch(fetchProjectKey(project)),
        { data: [{ token: 'key' }] },
    ],
    [
        'uploadUrl',
        () => store.dispatch(requestSymbolUploadUrl(project)),
        { data: { upload_url: UPLOAD_URL, token: 'token' } },
    ],
    ['crashReport', () => getCrashReport(), { status: 'waiting', crash: null }],
] as const;

it.each(dataRequests)(
    'JSON is accepted with any content type: %s',
    async (route, send, body) => {
        server.reply(route, {
            body: JSON.stringify(body),
            contentType: 'text/plain',
        });

        await expect(send()).resolves.toBeDefined();
    },
);

describe('errors', () => {
    it('have the same names as before', async () => {
        server.reply('organizations', { status: 500 });
        server.reply('uploadFile', { status: 500 });
        server.reply('projectKey', { body: { data: [] } });

        expect(await errorOf(getOrganizations())).toBe(
            'HttpError: Failed to fetch organizations (500)',
        );
        expect(await errorOf(upload())).toBe(
            'Error: Failed to upload symbol file (500)',
        );
        expect(await errorOf(store.dispatch(fetchProjectKey(project)))).toBe(
            'Error: No project key found for this project',
        );
    });

    it.each(exactFailures)(
        'of the crash report contain the cause: %s',
        async (_, reply, name, message) => {
            server.reply('crashReport', reply);

            expect(await errorOf(getCrashReport())).toBe(
                `Error: ${CRASH_REPORT_ERROR}. ${name}: ${message}`,
            );
        },
    );

    it('of the crash report contain the status', async () => {
        server.reply('crashReport', { status: 500 });

        expect(await errorOf(getCrashReport())).toBe(
            `Error: ${CRASH_REPORT_ERROR}. Error: ${CRASH_REPORT_ERROR} (500)`,
        );
    });

    it.each(dataRequests)('tell if %s is a web page', async (route, send) => {
        jest.spyOn(console, 'error').mockImplementation();
        server.reply(route, { body: '<html>' });

        expect(await errorOf(send())).toContain(
            'SyntaxError: Unexpected token',
        );
    });

    it('of the crash report cover a reply of null', async () => {
        server.reply('crashReport', { body: null });

        expect(await errorOf(getCrashReport())).toContain(
            `Error: ${CRASH_REPORT_ERROR}. TypeError: `,
        );
    });
});

describe('crash report', () => {
    const rawCrash = {
        reason: 'Assert',
        title: 'Assert at main',
        captured_date: '2026-12-01',
        frames: [],
    };
    const crash = {
        reason: 'Assert',
        title: 'Assert at main',
        capturedDate: '2026-12-01',
        frames: [],
    };

    it('is converted', async () => {
        const body = { status: 'processed', crash: rawCrash };
        server.reply('crashReport', { body });

        expect(await getCrashReport()).toEqual({
            status: 'processed',
            crash,
        });
    });

    it.each([
        ['waiting', null],
        ['processing', null],
        ['processed', crash],
        ['symbolicated', crash],
    ] as const)('has a finished crash if %s: %j', (status, expected) => {
        expect(getFinishedCrash({ status, crash })).toEqual(expected);
        expect(getFinishedCrash({ status, crash: null })).toBeNull();
    });

    it('is not affected by a signal which is aborted later', async () => {
        const controller = new AbortController();
        const report = await getCrashReport(controller.signal);
        controller.abort();

        expect(report).toEqual({ status: 'waiting', crash: null });
    });

    it('can be aborted right after the start', async () => {
        server.reply('crashReport', deferred<Reply>().promise);
        const controller = new AbortController();
        const error = getCrashReport(controller.signal).catch(e => e);
        controller.abort();

        expect(await error).toHaveProperty('name', 'AbortError');
    });
});

describe('store', () => {
    it('keeps no results, errors and files', async () => {
        server.reply('crashReport', { status: 500 });
        const before = store.getState().memfaultApi;

        await getOrganizations();
        await upload();
        await errorOf(getCrashReport());

        const { queries, mutations } = store.getState().memfaultApi;
        expect(queries).toEqual({});
        expect(mutations).toEqual({});
        expect(store.getState().memfaultApi.provided).toEqual(before.provided);
    });

    it('gives each of two simultaneous requests its own reply', async () => {
        const firstReply = deferred<Reply>();
        const secondReply = deferred<Reply>();
        server.reply('organizations', firstReply.promise, secondReply.promise);

        const first = getOrganizations();
        const second = getOrganizations();
        secondReply.resolve({ body: { data: [org('b')] } });
        expect(await second).toEqual([org('b')]);

        firstReply.resolve({ body: { data: [org('a')] } });
        expect(await first).toEqual([org('a')]);
    });
});
