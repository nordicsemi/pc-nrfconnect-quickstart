/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createStore } from '../../../../app/store';
import {
    deferred,
    type FakeServer,
    type Reply,
    startFakeServer,
} from '../../../memfault/test/fakeServer';
import { fetchCrashBaseline, pollForNewCrash } from './crashReportEffects';

// Polling and the comparison of crashes is tested in TestCrash.test.tsx

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('../../../memfault/test/fakeAuth'),
);

let server: FakeServer;
let controller: AbortController;

beforeEach(() => {
    server = startFakeServer();
    controller = new AbortController();
});

afterEach(() => {
    server.stop();
});

const wait = () =>
    new Promise(resolve => {
        setTimeout(resolve, 20);
    });

describe.each([
    ['fetchCrashBaseline', () => fetchCrashBaseline('SN1', controller.signal)],
    ['pollForNewCrash', () => pollForNewCrash('SN1', null, controller.signal)],
] as const)('%s', (_, create) => {
    const start = () => {
        const { dispatch } = createStore();
        const thunk = create() as ReturnType<typeof fetchCrashBaseline>;
        return dispatch(thunk).catch(e => e);
    };

    it('aborts the running request', async () => {
        server.reply('crashReport', deferred<Reply>().promise);
        const error = start();
        await wait();
        controller.abort();

        expect(await error).toHaveProperty('name', 'AbortError');
        expect(server.requests).toHaveLength(1);
        expect(server.requests[0].aborted).toBe(true);
    });

    it('sends no request if it is aborted already', async () => {
        controller.abort();

        expect(await start()).toHaveProperty('name', 'AbortError');
        expect(server.requests).toHaveLength(0);
    });
});

it('can be aborted between two polls', async () => {
    const { dispatch } = createStore();
    const error = dispatch(
        pollForNewCrash('SN1', null, controller.signal),
    ).catch(e => e);
    await wait();
    controller.abort();

    expect(await error).toHaveProperty('name', 'AbortError');
    expect(server.requests).toHaveLength(1);
});
