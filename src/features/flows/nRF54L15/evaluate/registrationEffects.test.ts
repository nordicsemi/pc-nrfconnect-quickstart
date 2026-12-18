/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { persistNickname } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { reset as resetDevice } from '../../../device/deviceLib';
import { type Choice, setChoice } from '../../../device/deviceSlice';
import { setAccessToken } from '../../../memfault/memfaultSlice';
import {
    conflict,
    emptySuccesses,
    failures,
    refreshFailures,
    unauthorized,
    unusableReplies,
} from '../../../memfault/test/failures';
import {
    type FakeServer,
    paging,
    type Reply,
    type RouteName,
    UPLOAD_URL,
} from '../../../memfault/test/fakeServer';
import {
    getRegistration,
    setDeviceInfo,
    setDeviceInfoError,
    setSelectedOrgSlug,
    setSelectedProjectSlug,
} from './cloudEvaluateSlice';
import { setDeviceProjectKey } from './device';
import { registerDevice } from './registrationEffects';
import {
    choice,
    createTestStore,
    device,
    deviceInfo,
    ELF,
    setupWorld,
    type Store,
    teardownWorld,
    VCOM_INDEX,
} from './test/setup';

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('../../../memfault/test/fakeAuth'),
);
jest.mock('./device');
jest.mock('../../../device/deviceLib');

const ALL_STEPS = [
    'projectKey',
    'write key',
    'reset device',
    'registerDevice',
    'read file',
    'uploadUrl',
    'uploadFile',
    'finalize',
];

let server: FakeServer;
let readFile: jest.SpyInstance;
let errorReports: () => string[];
let store: Store;

beforeEach(() => {
    ({ server, readFile, errorReports } = setupWorld());
    store = createTestStore();
    prepare();
});

afterEach(() => {
    teardownWorld(server);
});

const prepare = (info: Parameters<typeof setDeviceInfo>[0] = deviceInfo) => {
    store.dispatch(setAccessToken('stored-token'));
    store.dispatch(setSelectedOrgSlug('org-a'));
    store.dispatch(setSelectedProjectSlug('project-a'));
    store.dispatch(setDeviceInfo(info));
};

/* Returns the steps in the order in which they were started */
const run = async () => {
    const steps: string[] = [];
    const push = server.requests.push.bind(server.requests);
    server.requests.push = (...requests) => {
        steps.push(...requests.map(({ route }) => route));
        return push(...requests);
    };
    const track = (mock: jest.Mock | jest.SpyInstance, name: string) => {
        const implementation = mock.getMockImplementation();
        mock.mockImplementation((...args: unknown[]) => {
            steps.push(name);
            return implementation?.(...args);
        });
    };
    track(jest.mocked(setDeviceProjectKey), 'write key');
    track(jest.mocked(resetDevice), 'reset device');
    track(readFile, 'read file');

    await store.dispatch(registerDevice(VCOM_INDEX));
    return steps;
};

const registration = () => getRegistration(store.getState());

const bodyOf = (route: RouteName) =>
    JSON.parse(server.requestsTo(route)[0].text);

const expectSuccess = (key = 'project-key') => {
    expect(registration()).toEqual({ status: 'success', key });
    expect(errorReports()).toEqual([]);
};

const expectFailure = (phase: string, message: string) => {
    expect(registration().status).toBe('error');
    expect(registration().message).toContain(message);
    expect(errorReports()).toHaveLength(1);
    expect(errorReports()[0]).toContain(`[Device registration / ${phase}]`);
    expect(errorReports()[0]).toContain(message);
};

describe('success', () => {
    it('does all steps in order', async () => {
        expect(await run()).toEqual(ALL_STEPS);

        expectSuccess();
        expect(setDeviceProjectKey).toHaveBeenCalledWith(
            device,
            VCOM_INDEX,
            'project-key',
        );
        expect(resetDevice).toHaveBeenCalledWith(device);
        expect(readFile.mock.calls[0][0]).toMatch(/fw\.elf$/);
        expect([...server.requestsTo('uploadFile')[0].bytes]).toEqual([...ELF]);
        expect(bodyOf('finalize').file.token).toBe('upload-token');
    });

    it('uses the selected organization and project', async () => {
        await run();

        server.requests
            .filter(({ route }) => route !== 'uploadFile')
            .forEach(({ url, headers }) => {
                expect(url).toContain(
                    '/organizations/org-a/projects/project-a/',
                );
                expect(headers.authorization).toBe('Bearer stored-token');
            });
        const [upload] = server.requestsTo('uploadFile');
        expect(upload.url).toBe(UPLOAD_URL);
        expect(upload.headers).not.toHaveProperty('authorization');
    });

    it('shows the stages', async () => {
        const stages = new Set<string | undefined>();
        const unsubscribe = store.subscribe(() => {
            stages.add(registration().stage ?? registration().status);
        });
        await run();
        unsubscribe();

        expect([...stages]).toEqual([
            'assign-project-key',
            'reset-device',
            'register-device',
            'success',
        ]);
    });

    it('succeeds if the symbol file exists already', async () => {
        server.reply('finalize', { status: 409 });

        expect(await run()).toEqual(ALL_STEPS);
        expectSuccess();
    });

    describe.each(['registerDevice', 'uploadFile', 'finalize'] as const)(
        'reply to %s',
        route => {
            it.each(emptySuccesses)('accepts %s', async (_, reply) => {
                server.reply(route, reply);

                expect(await run()).toEqual(ALL_STEPS);
                expectSuccess();
            });
        },
    );
});

describe('payloads', () => {
    it.each([
        ['one key', { data: [{ token: 'key-1' }] }],
        [
            'one key with paging',
            { data: [{ token: 'key-1' }], paging: paging(1) },
        ],
        [
            'several keys with several pages',
            {
                data: [{ token: 'key-1' }, { token: 'key-2' }],
                paging: paging(2, 5),
            },
        ],
    ])('writes the first project key for %s', async (_, body) => {
        server.reply('projectKey', { body });
        await run();

        expect(setDeviceProjectKey).toHaveBeenCalledWith(
            device,
            VCOM_INDEX,
            'key-1',
        );
        expectSuccess('key-1');
    });

    it.each([
        ['without nickname', '', {}],
        ['with nickname', 'My DK', { nickname: 'My DK' }],
    ])('registers the device %s', async (_, nickname, expected) => {
        persistNickname(device.serialNumber, nickname);
        await run();

        expect(bodyOf('registerDevice')).toEqual({
            device_serial: 'MFLT1',
            hardware_version: 'hw1',
            ...expected,
        });
    });

    it('uses a default for an unknown hardware version', async () => {
        prepare({ serialNumber: 'MFLT1' });
        await run();

        expect(bodyOf('registerDevice').hardware_version).toBe('nrf54l15dk');
    });

    it.each([
        [
            'version and type',
            { swVersion: '1.0.0', swType: 'app' },
            { software_version: { version: '1.0.0', software_type: 'app' } },
        ],
        [
            'only the version',
            { swVersion: '1.0.0' },
            { software_version: { version: '1.0.0' } },
        ],
        [
            'only the type',
            { swType: 'app' },
            { software_version: { software_type: 'app' } },
        ],
        ['neither version nor type', {}, {}],
    ])('finalizes with %s', async (_, info, expected) => {
        prepare({ serialNumber: 'MFLT1', ...info });
        await run();

        expect(bodyOf('finalize')).toEqual({
            file: { token: 'upload-token' },
            ...expected,
        });
    });
});

describe('symbol file', () => {
    const chooseFirmware = (changes: object) => {
        store.dispatch(setChoice({ ...choice, ...changes } as Choice));
        prepare();
    };

    it.each([
        [
            'no ELF file',
            { programmingOptions: { firmwareList: [{ file: 'fw.hex' }] } },
        ],
        ['no firmware', { programmingOptions: { firmwareList: [] } }],
        [
            'firmware with an action list',
            { type: 'action-list', programmingOptions: { actions: [] } },
        ],
    ])('is skipped for %s', async (_, changes) => {
        chooseFirmware(changes);

        expect(await run()).toEqual(ALL_STEPS.slice(0, 4));
        expectSuccess();
    });

    it('is skipped if no firmware was chosen', async () => {
        store.dispatch(setChoice(undefined));
        prepare();

        expect(await run()).toEqual(ALL_STEPS.slice(0, 4));
        expectSuccess();
    });

    it('is taken from the first firmware which has one', async () => {
        chooseFirmware({
            programmingOptions: {
                firmwareList: [
                    { file: '1.hex' },
                    { file: '2.hex', elfFile: '2.elf' },
                    { file: '3.hex', elfFile: '3.elf' },
                ],
            },
        });
        await run();

        expect(readFile).toHaveBeenCalledTimes(1);
        expect(readFile.mock.calls[0][0]).toMatch(/2\.elf$/);
        expectSuccess();
    });

    it('reports if the file cannot be read', async () => {
        readFile.mockRejectedValue(new Error('ENOENT'));
        await run();

        expectFailure('upload-symbols', 'ENOENT');
        expect(server.requestsTo('uploadFile')).toHaveLength(0);
        expect(server.requestsTo('finalize')).toHaveLength(0);
    });
});

const requests = [
    {
        route: 'projectKey' as const,
        phase: 'get-project-key',
        message: 'Failed to fetch project key',
        success: { body: { data: [{ token: 'project-key' }] } },
    },
    {
        route: 'registerDevice' as const,
        phase: 'register',
        message: 'Device registration failed',
        success: { status: 201 },
    },
    {
        route: 'uploadUrl' as const,
        phase: 'upload-symbols',
        message: 'Failed to request upload URL',
        success: {
            body: { data: { upload_url: UPLOAD_URL, token: 'upload-token' } },
        },
    },
    {
        route: 'uploadFile' as const,
        phase: 'upload-symbols',
        message: 'Failed to upload symbol file',
        success: { status: 200 },
    },
    {
        route: 'finalize' as const,
        phase: 'upload-symbols',
        message: 'Failed to finalize symbol file',
        success: { status: 201 },
    },
];

const stepsUntil = (route: string) =>
    ALL_STEPS.slice(0, ALL_STEPS.indexOf(route) + 1);

describe.each(requests)('failure: $route', ({ route, phase, message }) => {
    it.each(route === 'finalize' ? failures : [...failures, conflict])(
        'stops on %s',
        async (_, reply, detail) => {
            server.reply(route, reply);

            expect(await run()).toEqual(stepsUntil(route));
            expectFailure(
                phase,
                reply instanceof Error ? detail : `${message} ${detail}`,
            );
        },
    );

    it('can be repeated, which does all steps again', async () => {
        server.reply(
            route,
            { status: 500 },
            requests.find(r => r.route === route)!.success,
        );
        await run();
        expect(registration().status).toBe('error');

        await store.dispatch(registerDevice(VCOM_INDEX));

        expect(registration().status).toBe('success');
        expect(server.requestsTo('projectKey')).toHaveLength(2);
        expect(setDeviceProjectKey).toHaveBeenCalledTimes(
            route === 'projectKey' ? 1 : 2,
        );
    });
});

describe.each(
    requests.filter(r => ['projectKey', 'uploadUrl'].includes(r.route)),
)('unusable reply: $route', ({ route, phase }) => {
    it.each([
        ...unusableReplies,
        ['missing data', { body: {} }] as [string, Reply],
        ['null data', { body: { data: null } }] as [string, Reply],
    ])('stops on %s', async (_, reply) => {
        server.reply(route, reply);

        expect(await run()).toEqual(stepsUntil(route));
        expectFailure(phase, '');
    });
});

it('stops if there is no project key', async () => {
    server.reply('projectKey', { body: { data: [] } });

    expect(await run()).toEqual(['projectKey']);
    expectFailure('get-project-key', 'No project key found for this project');
});

describe.each(requests.filter(r => r.route !== 'uploadFile'))(
    'expired token: $route',
    ({ route, phase, message, success }) => {
        const index = ALL_STEPS.indexOf(route);

        it('is refreshed and the steps continue', async () => {
            server.reply(route, { status: 401 }, success);

            expect(await run()).toEqual([
                ...ALL_STEPS.slice(0, index + 1),
                'token',
                ...ALL_STEPS.slice(index),
            ]);
            expectSuccess();
            const authorizations = server.requests
                .filter(r => !['token', 'uploadFile'].includes(r.route))
                .map(r => r.headers.authorization);
            expect(authorizations.at(-1)).toBe('Bearer fresh-token');
        });

        it('stops on the second 401', async () => {
            server.reply(route, { status: 401 });

            expect(await run()).toEqual([
                ...ALL_STEPS.slice(0, index + 1),
                'token',
                route,
            ]);
            expectFailure(phase, `${message} (401)`);
        });

        it.each(refreshFailures)(
            'stops if refreshing fails with %s',
            async (_, reply, detail) => {
                server.reply(route, { status: 401 });
                server.reply('token', reply);

                expect(await run()).toEqual([
                    ...ALL_STEPS.slice(0, index + 1),
                    'token',
                ]);
                expectFailure(phase, detail);
            },
        );
    },
);

it('does not refresh the token if the upload URL answers 401', async () => {
    server.reply('uploadFile', unauthorized[1]);

    expect(await run()).toEqual(stepsUntil('uploadFile'));
    expectFailure('upload-symbols', 'Failed to upload symbol file (401)');
});

it('refreshes a token which expires twice', async () => {
    server.reply('projectKey', { status: 401 }, requests[0].success);
    server.reply('finalize', { status: 401 }, { status: 201 });
    server.reply(
        'token',
        { body: { access_token: 'token-1' } },
        { body: { access_token: 'token-2' } },
    );
    await run();

    expectSuccess();
    expect(
        server.requests
            .filter(r => !['token', 'uploadFile'].includes(r.route))
            .map(r => r.headers.authorization),
    ).toEqual([
        'Bearer stored-token',
        'Bearer token-1',
        'Bearer token-1',
        'Bearer token-1',
        'Bearer token-1',
        'Bearer token-2',
    ]);
});

describe('device failures', () => {
    it('stops if the key cannot be written', async () => {
        jest.mocked(setDeviceProjectKey).mockRejectedValue(
            new Error('timeout'),
        );

        expect(await run()).toEqual(['projectKey', 'write key']);
        expectFailure('set-project-key', 'timeout');
    });

    it('stops if the device cannot be reset', async () => {
        jest.mocked(resetDevice).mockRejectedValue(new Error('Reset failed'));

        expect(await run()).toEqual([
            'projectKey',
            'write key',
            'reset device',
        ]);
        expectFailure('reset-device', 'Reset failed');
    });
});

describe('missing data', () => {
    it.each([
        ['organization', () => store.dispatch(setSelectedOrgSlug(''))],
        ['project', () => store.dispatch(setSelectedProjectSlug(''))],
    ])('stops without %s', async (_, remove) => {
        remove();

        expect(await run()).toEqual([]);
        expectFailure('validate', 'Missing authentication data');
    });

    it.each([
        ['device info', () => store.dispatch(setDeviceInfoError('No reply'))],
        [
            'serial number',
            () => store.dispatch(setDeviceInfo({ serialNumber: '' })),
        ],
    ])('stops without %s', async (_, remove) => {
        remove();

        expect(await run()).toEqual([]);
        expectFailure('validate', 'Missing device serial number');
    });
});
