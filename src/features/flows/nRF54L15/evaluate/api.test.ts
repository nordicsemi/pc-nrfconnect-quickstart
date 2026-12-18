/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { describeError } from '@nordicsemiconductor/pc-nrfconnect-shared';
import fs from 'node:fs';

import { type ApiClient, createApiClient } from './test/apiClient';
import {
    conflict,
    emptySuccesses,
    failures,
    refreshFailures,
    unauthorized,
    unusableReplies,
} from './test/failures';
import { inMain as auth, resetFakeAuth } from './test/fakeAuth';
import {
    type FakeServer,
    org,
    paging,
    project,
    type RouteName,
    startFakeServer,
    UPLOAD_URL,
} from './test/fakeServer';

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('./test/fakeAuth'),
);

const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0xff, 0x0a]);

let server: FakeServer;

beforeEach(() => {
    resetFakeAuth();
    server = startFakeServer();
    jest.spyOn(fs.promises, 'readFile').mockResolvedValue(ELF);
});

afterEach(() => {
    server.stop();
    jest.restoreAllMocks();
    expect(server.unexpected).toEqual([]);
});

const errorOf = async (promise: Promise<unknown>) => {
    try {
        await promise;
    } catch (e) {
        return describeError(e);
    }
    throw new Error('Expected an error');
};

const params = { deviceSerial: 'SN1', hardwareVersion: 'hw1' };

const calls: {
    route: RouteName;
    call: (api: ApiClient) => Promise<unknown>;
    message: string;
}[] = [
    {
        route: 'provision',
        call: api => api.getOrganizations(),
        message: 'Failed to obtain your Memfault account',
    },
    {
        route: 'organizations',
        call: api => api.getOrganizations(),
        message: 'Failed to fetch organizations',
    },
    {
        route: 'projects',
        call: api => api.getProjects('org-a'),
        message: 'Failed to fetch projects',
    },
    {
        route: 'projectKey',
        call: api => api.getProjectKey('org-a', 'project-a'),
        message: 'Failed to fetch project key',
    },
    {
        route: 'registerDevice',
        call: api => api.registerDevice('org-a', 'project-a', params),
        message: 'Device registration failed',
    },
    {
        route: 'uploadUrl',
        call: api => api.uploadSymbols('org-a', 'project-a', 'fw.elf'),
        message: 'Failed to request upload URL',
    },
    {
        route: 'uploadFile',
        call: api => api.uploadSymbols('org-a', 'project-a', 'fw.elf'),
        message: 'Failed to upload symbol file',
    },
    {
        route: 'finalize',
        call: api => api.uploadSymbols('org-a', 'project-a', 'fw.elf'),
        message: 'Failed to finalize symbol file',
    },
    {
        route: 'crashReport',
        call: api => api.getCrashBaseline('SN1'),
        message: 'Failed to fetch crash report from the cloud',
    },
];

const callTo = (route: RouteName) => calls.find(c => c.route === route)!;

const withMemfaultAuth = calls.filter(
    ({ route }) => !['provision', 'uploadFile', 'crashReport'].includes(route),
);

describe.each(calls)('every request: $route', ({ route, call, message }) => {
    const replies = route === 'finalize' ? failures : [...failures, conflict];

    it.each(replies)('fails on %s', async (_, reply, detail) => {
        server.reply(route, reply);

        const error = await errorOf(call(createApiClient('stored-token')));

        expect(error).toContain(detail);
        if (!(reply instanceof Error)) {
            expect(error).toContain(message);
        }
        expect(server.requestsTo(route)).toHaveLength(1);
        expect(server.requestsTo('token')).toHaveLength(0);
    });
});

describe.each(withMemfaultAuth)('Memfault token: $route', ({ route, call }) => {
    const authorizations = () =>
        server.requestsTo(route).map(r => r.headers.authorization);

    it('uses the stored token', async () => {
        await call(createApiClient('stored-token'));

        expect(authorizations()).toEqual(['Bearer stored-token']);
        expect(server.requestsTo('token')).toHaveLength(0);
    });

    it('fetches a token if there is none', async () => {
        await call(createApiClient());

        expect(authorizations()).toEqual(['Bearer fresh-token']);
        expect(server.requestsTo('token')).toHaveLength(1);
    });

    it('refreshes the token once on a 401 and tries again', async () => {
        server.reply(route, { status: 401 }, { body: successBody(route) });

        await call(createApiClient('stored-token'));

        expect(authorizations()).toEqual([
            'Bearer stored-token',
            'Bearer fresh-token',
        ]);
        expect(server.requestsTo('token')).toHaveLength(1);
    });

    it('gives up after the second 401', async () => {
        server.reply(route, { status: 401 });

        const error = await errorOf(call(createApiClient('stored-token')));

        expect(error).toContain(`${callTo(route).message} (401)`);
        expect(server.requestsTo(route)).toHaveLength(2);
        expect(server.requestsTo('token')).toHaveLength(1);
    });

    it('reports a different error of the second try', async () => {
        server.reply(route, { status: 401 }, { status: 503 });

        const error = await errorOf(call(createApiClient('stored-token')));

        expect(error).toContain(`${callTo(route).message} (503)`);
        expect(server.requestsTo(route)).toHaveLength(2);
    });

    it.each(refreshFailures)(
        'reports if refreshing the token fails with %s',
        async (_, reply, detail) => {
            server.reply(route, { status: 401 });
            server.reply('token', reply);

            const error = await errorOf(call(createApiClient('stored-token')));

            expect(error).toContain(detail);
            if (!(reply instanceof Error)) {
                expect(error).toContain('Failed to obtain Memfault access');
            }
            expect(server.requestsTo(route)).toHaveLength(1);
            expect(server.requestsTo('token')).toHaveLength(1);
        },
    );

    it('reports if there is no ID token for refreshing', async () => {
        server.reply(route, () => {
            auth.getIdToken.mockResolvedValue({
                status: false,
                error: 'Session expired',
            });
            return { status: 401 };
        });

        const error = await errorOf(call(createApiClient('stored-token')));

        expect(error).toContain('Session expired');
        expect(server.requestsTo(route)).toHaveLength(1);
        expect(server.requestsTo('token')).toHaveLength(0);
    });
});

describe.each([
    callTo('provision'),
    callTo('uploadFile'),
    callTo('crashReport'),
])('no token refresh: $route', ({ route, call, message }) => {
    it('fails on the first 401', async () => {
        server.reply(route, unauthorized[1]);

        const error = await errorOf(call(createApiClient('stored-token')));

        expect(error).toContain(message);
        expect(error).toContain('(401)');
        expect(server.requestsTo(route)).toHaveLength(1);
        expect(server.requestsTo('token')).toHaveLength(0);
    });
});

describe.each(
    (
        [
            'organizations',
            'projects',
            'projectKey',
            'uploadUrl',
            'crashReport',
        ] as const
    ).map(callTo),
)('needs a usable reply: $route', ({ route, call }) => {
    it.each(unusableReplies)('fails on %s', async (_, reply) => {
        server.reply(route, reply);

        await expect(
            call(createApiClient('stored-token')),
        ).rejects.toBeDefined();
        expect(server.requestsTo(route)).toHaveLength(1);
    });
});

describe.each(
    (['provision', 'registerDevice', 'uploadFile', 'finalize'] as const).map(
        callTo,
    ),
)('does not need a body: $route', ({ route, call }) => {
    it.each(emptySuccesses)('succeeds on %s', async (_, reply) => {
        server.reply(route, reply);

        await call(createApiClient('stored-token'));

        expect(server.requestsTo(route)).toHaveLength(1);
    });
});

describe('provision and token', () => {
    it('both send the ID token', async () => {
        await createApiClient().getOrganizations();

        expect(server.routes()).toEqual([
            'provision',
            'token',
            'organizations',
        ]);
        const [provision, token] = server.requests;
        expect(provision.headers.authorization).toBe('Bearer id-token');
        expect(token.headers.authorization).toBe('Bearer id-token');
    });

    it.each(unusableReplies)('token fails on %s', async (_, reply) => {
        server.reply('token', reply);

        await expect(
            createApiClient().getProjects('org-a'),
        ).rejects.toBeDefined();
        expect(server.requestsTo('projects')).toHaveLength(0);
    });

    it.each([...failures, conflict, unauthorized])(
        'token fails on %s',
        async (_, reply, detail) => {
            server.reply('token', reply);

            const error = await errorOf(createApiClient().getProjects('org-a'));

            expect(error).toContain(detail);
            expect(server.requestsTo('token')).toHaveLength(1);
            expect(server.requestsTo('projects')).toHaveLength(0);
        },
    );

    it('ignores additional fields of the token', async () => {
        server.reply('token', {
            body: { access_token: 'other', refresh_token: 'x', future: {} },
        });

        await createApiClient().getProjects('org-a');

        expect(server.requestsTo('projects')[0].headers.authorization).toBe(
            'Bearer other',
        );
    });

    it('keeps the fetched token for the next request', async () => {
        const api = createApiClient();

        await api.getProjects('org-a');
        await api.getProjectKey('org-a', 'project-a');

        expect(server.requestsTo('token')).toHaveLength(1);
    });

    // Sends 'Bearer undefined' today
    it.failing('fails if the reply contains no token', async () => {
        server.reply('token', { body: { expires_in: 3600 } });

        await expect(
            createApiClient().getProjects('org-a'),
        ).rejects.toBeDefined();
    });
});

describe.each([
    {
        route: 'organizations' as const,
        item: org,
        call: (api: ApiClient) => api.getOrganizations(),
        url: 'https://api.memfault.com/api/v0/organizations',
    },
    {
        route: 'projects' as const,
        item: project,
        call: (api: ApiClient) => api.getProjects('org-a'),
        url: 'https://api.memfault.com/api/v0/organizations/org-a/projects',
    },
])('list: $route', ({ route, item, call, url }) => {
    const many = [...Array(20).keys()].map(i => item(`${i}`, i));

    it('sends the request', async () => {
        await call(createApiClient('stored-token'));

        expect(server.requestsTo(route)).toEqual([
            expect.objectContaining({ method: 'GET', url, text: '' }),
        ]);
    });

    it.each([
        ['no items', []],
        ['one item', [item('a')]],
        ['many items', many],
    ])('returns %s without paging', async (_, data) => {
        server.reply(route, { body: { data } });

        expect(await call(createApiClient('stored-token'))).toEqual(data);
    });

    it.each([
        ['no items', []],
        ['one item', [item('a')]],
        ['many items', many],
    ])('returns %s with paging', async (_, data) => {
        server.reply(route, { body: { data, paging: paging(data.length) } });

        expect(await call(createApiClient('stored-token'))).toEqual(data);
    });

    // Documents the current behaviour: further pages are not loaded
    it('returns only the first of several pages', async () => {
        server.reply(route, { body: { data: many, paging: paging(20, 45) } });

        expect(await call(createApiClient('stored-token'))).toEqual(many);
        expect(server.requestsTo(route)).toHaveLength(1);
    });

    it('accepts additional fields', async () => {
        server.reply(route, {
            body: { data: [{ ...item('a'), future: { x: 1 } }], other: true },
        });

        expect(await call(createApiClient('stored-token'))).toEqual([
            expect.objectContaining(item('a')),
        ]);
    });
});

describe('projects', () => {
    it('encodes the slug', async () => {
        await createApiClient('stored-token').getProjects('a/b c?');

        expect(server.requestsTo('projects')[0].url).toBe(
            'https://api.memfault.com/api/v0/organizations/a%2Fb%20c%3F/projects',
        );
    });

    // Returns no list today, which crashes the screen
    it.failing.each([
        ['missing', {}],
        ['null', { data: null }],
    ])('fails if data is %s', async (_, body) => {
        server.reply('projects', { body });

        await expect(
            createApiClient('stored-token').getProjects('org-a'),
        ).rejects.toBeDefined();
    });
});

describe('project key', () => {
    const getKey = () =>
        createApiClient('stored-token').getProjectKey('org-a', 'project-a');

    it('sends the request with encoded slugs', async () => {
        await createApiClient('stored-token').getProjectKey('a/b', 'c d');

        expect(server.requestsTo('projectKey')).toEqual([
            expect.objectContaining({
                method: 'GET',
                url: 'https://api.memfault.com/api/v0/organizations/a%2Fb/projects/c%20d/data-routes',
                text: '',
            }),
        ]);
    });

    it.each([
        ['one key', { data: [{ token: 'key-1' }] }],
        [
            'one key with paging',
            { data: [{ token: 'key-1' }], paging: paging(1) },
        ],
        ['several keys', { data: [{ token: 'key-1' }, { token: 'key-2' }] }],
        [
            'several keys with several pages',
            {
                data: [{ token: 'key-1' }, { token: 'key-2' }],
                paging: paging(2, 5),
            },
        ],
        // Documents the current behaviour: deactivated keys are not skipped
        [
            'a deactivated first key',
            {
                data: [
                    { token: 'key-1', deactivated_date: '2026-01-01' },
                    { token: 'key-2', deactivated_date: null },
                ],
            },
        ],
    ])('returns the first key for %s', async (_, body) => {
        server.reply('projectKey', { body });

        expect(await getKey()).toBe('key-1');
        expect(server.requestsTo('projectKey')).toHaveLength(1);
    });

    it.each([
        ['an empty list', { data: [] }],
        ['an empty list with paging', { data: [], paging: paging(0) }],
        ['a key without token', { data: [{ id: 1 }] }],
        ['a key with an empty token', { data: [{ token: '' }] }],
    ])('fails for %s', async (_, body) => {
        server.reply('projectKey', { body });

        expect(await errorOf(getKey())).toContain('No project key found');
    });

    it.each([
        ['missing', {}],
        ['null', { data: null }],
    ])('fails if data is %s', async (_, body) => {
        server.reply('projectKey', { body });

        await expect(getKey()).rejects.toBeDefined();
    });
});

describe('register device', () => {
    it.each([
        ['with nickname', { nickname: 'My DK' }, { nickname: 'My DK' }],
        ['without nickname', {}, {}],
        ['with empty nickname', { nickname: '' }, {}],
    ])('sends the request %s', async (_, extra, expectedExtra) => {
        await createApiClient('stored-token').registerDevice('a/b', 'c d', {
            ...params,
            ...extra,
        });

        const [request] = server.requestsTo('registerDevice');
        expect(request.method).toBe('POST');
        expect(request.url).toBe(
            'https://api.memfault.com/api/v0/organizations/a%2Fb/projects/c%20d/quickstart/register-device',
        );
        expect(request.headers['content-type']).toBe('application/json');
        expect(JSON.parse(request.text)).toEqual({
            device_serial: 'SN1',
            hardware_version: 'hw1',
            ...expectedExtra,
        });
    });
});

describe('upload symbols', () => {
    const upload = (softwareVersion?: object) =>
        createApiClient('stored-token').uploadSymbols(
            'a/b',
            'c d',
            'fw.elf',
            softwareVersion,
        );

    it('sends three requests in order', async () => {
        await upload();

        expect(server.routes()).toEqual([
            'uploadUrl',
            'uploadFile',
            'finalize',
        ]);

        const [uploadUrl, uploadFile, finalize] = server.requests;
        const projectUrl =
            'https://api.memfault.com/api/v0/organizations/a%2Fb/projects/c%20d';

        expect(uploadUrl.url).toBe(`${projectUrl}/upload`);
        expect(uploadUrl.headers['content-type']).toBe('application/json');
        expect(uploadUrl.text).toBe('{}');

        expect(uploadFile.url).toBe(UPLOAD_URL);
        expect(uploadFile.headers['content-type']).toBe(
            'application/octet-stream',
        );
        expect([...uploadFile.bytes]).toEqual([...ELF]);

        expect(finalize.url).toBe(`${projectUrl}/symbols`);
        expect(finalize.headers['content-type']).toBe('application/json');
    });

    it('does not send a token to the upload URL', async () => {
        await upload();

        const [request] = server.requestsTo('uploadFile');
        expect(request.headers).not.toHaveProperty('authorization');
    });

    it('uploads an empty file', async () => {
        jest.spyOn(fs.promises, 'readFile').mockResolvedValue(Buffer.alloc(0));

        await upload();

        expect(server.requestsTo('uploadFile')[0].bytes).toHaveLength(0);
        expect(server.requestsTo('finalize')).toHaveLength(1);
    });

    it.each([
        ['missing', {}],
        ['null', { data: null }],
    ])('fails if data of the upload URL is %s', async (_, body) => {
        server.reply('uploadUrl', { body });

        await expect(upload()).rejects.toBeDefined();
        expect(server.requestsTo('uploadFile')).toHaveLength(0);
    });

    it('succeeds if the symbol file exists already', async () => {
        server.reply('finalize', { status: 409, body: { error: 'exists' } });

        await upload();

        expect(server.requestsTo('finalize')).toHaveLength(1);
    });

    it('succeeds if the symbol file exists already after a 401', async () => {
        server.reply('finalize', { status: 401 }, { status: 409 });

        await upload();

        expect(server.requestsTo('finalize')).toHaveLength(2);
        expect(server.requestsTo('uploadFile')).toHaveLength(1);
    });

    it.each([
        [
            'version and type',
            { version: '1.0.0', softwareType: 'app' },
            { software_version: { version: '1.0.0', software_type: 'app' } },
        ],
        [
            'only the version',
            { version: '1.0.0' },
            { software_version: { version: '1.0.0' } },
        ],
        [
            'only the type',
            { softwareType: 'app' },
            { software_version: { software_type: 'app' } },
        ],
        ['neither version nor type', {}, {}],
        ['no software version', undefined, {}],
    ])('finalizes with %s', async (_, softwareVersion, expected) => {
        await upload(softwareVersion);

        expect(JSON.parse(server.requestsTo('finalize')[0].text)).toEqual({
            file: { token: 'upload-token' },
            ...expected,
        });
    });
});

describe('crash report', () => {
    const crash = {
        reason: 'Assert',
        title: 'Assert at main',
        captured_date: '2026-12-01T10:00:00Z',
        frames: [],
    };

    const getBaseline = () => createApiClient().getCrashBaseline('SN 1/2&x=y');

    it('sends the request with the encoded serial and without token', async () => {
        await getBaseline();

        const [request] = server.requests;
        expect(request.method).toBe('GET');
        const url = new URL(request.url);
        expect(url.origin + url.pathname).toBe(
            'https://api.memfault.com/api/v0/quickstart/crash-report',
        );
        expect([...url.searchParams]).toEqual([
            ['device_serial', 'SN 1/2&x=y'],
        ]);
        expect(request.headers).not.toHaveProperty('authorization');
    });

    it.each(['processed', 'symbolicated'])(
        'returns the date of a %s crash',
        async status => {
            server.reply('crashReport', { body: { status, crash } });

            expect(await getBaseline()).toBe('2026-12-01T10:00:00Z');
        },
    );

    it.each([
        ['waiting without crash', { status: 'waiting', crash: null }],
        ['waiting with crash', { status: 'waiting', crash }],
        ['processing without crash', { status: 'processing', crash: null }],
        ['processing with crash', { status: 'processing', crash }],
        ['processed without crash', { status: 'processed', crash: null }],
        ['symbolicated without crash', { status: 'symbolicated', crash: null }],
        ['processed with missing crash', { status: 'processed' }],
        ['an unknown status', { status: 'future', crash }],
        ['a missing status', { crash }],
    ])('returns null for %s', async (_, body) => {
        server.reply('crashReport', { body });

        expect(await getBaseline()).toBeNull();
    });
});

function successBody(route: RouteName) {
    switch (route) {
        case 'organizations':
            return { data: [org('a')] };
        case 'projects':
            return { data: [project('a')] };
        case 'projectKey':
            return { data: [{ token: 'project-key' }] };
        case 'uploadUrl':
            return { data: { upload_url: UPLOAD_URL, token: 'upload-token' } };
        default:
            return {};
    }
}
