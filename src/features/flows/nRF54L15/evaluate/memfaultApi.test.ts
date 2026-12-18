/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createStore } from '../../../../app/store';
import { setAccessToken } from './cloudEvaluateSlice';
import {
    getFinishedCrash,
    memfaultApi,
    resultOf,
    untracked,
} from './memfaultApi';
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

const api = memfaultApi.endpoints;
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

const getOrganizations = () =>
    store.dispatch(api.getOrganizations.initiate(undefined, untracked));
const getCrashReport = () =>
    store.dispatch(api.getCrashReport.initiate('SN1', untracked));
const upload = () =>
    store.dispatch(
        api.uploadSymbolBinary.initiate(
            { uploadUrl: UPLOAD_URL, bytes: new Uint8Array([1, 2]) },
            untracked,
        ),
    );

const errorOf = async (request: { unwrap: () => Promise<unknown> }) => {
    const error = await resultOf(request).catch(e => e);
    expect(error).toBeInstanceOf(Error);
    return String(error);
};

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
        expect(
            await errorOf(
                store.dispatch(api.getProjectKey.initiate(project, untracked)),
            ),
        ).toBe('Error: No project key found for this project');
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

    it.each([
        [
            'organizations',
            () => api.getOrganizations.initiate(undefined, untracked),
        ],
        ['projects', () => api.getProjects.initiate('org-a', untracked)],
        ['projectKey', () => api.getProjectKey.initiate(project, untracked)],
        [
            'uploadUrl',
            () => api.requestSymbolUploadUrl.initiate(project, untracked),
        ],
        ['crashReport', () => api.getCrashReport.initiate('SN1', untracked)],
    ] as const)('tell if %s is a text', async (route, createRequest) => {
        jest.spyOn(console, 'error').mockImplementation();
        server.reply(route, { body: '<html>' });

        const action = createRequest() as ReturnType<
            typeof api.getOrganizations.initiate
        >;
        expect(await errorOf(store.dispatch(action))).toContain(
            'Error: Expected an object, but received text',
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

        expect(await resultOf(getCrashReport())).toEqual({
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

    it.each(['baseline reply is pending', 'request was just started'])(
        'can be aborted when the %s',
        async situation => {
            server.reply('crashReport', deferred<Reply>().promise);
            const request = getCrashReport();
            const error = resultOf(request).catch(e => e);
            if (situation.includes('pending')) {
                await new Promise(resolve => {
                    setTimeout(resolve, 10);
                });
                expect(server.requests).toHaveLength(1);
            }
            request.abort();

            expect(await error).toHaveProperty('name', 'AbortError');
        },
    );
});

describe('store', () => {
    it('keeps no results, errors and files', async () => {
        server.reply('crashReport', { status: 500 });
        const before = store.getState().memfaultApi;

        await resultOf(getOrganizations());
        await resultOf(upload());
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

        const first = resultOf(getOrganizations());
        const second = resultOf(getOrganizations());
        secondReply.resolve({ body: { data: [org('b')] } });
        expect(await second).toEqual([org('b')]);

        firstReply.resolve({ body: { data: [org('a')] } });
        expect(await first).toEqual([org('a')]);
    });
});
