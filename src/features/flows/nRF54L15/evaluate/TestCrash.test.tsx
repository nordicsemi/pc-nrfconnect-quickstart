/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';

import { endMemfaultSession } from '../../../memfault/memfaultApi';
import {
    conflict,
    failures,
    unauthorized,
    unusableReplies,
} from '../../../memfault/test/failures';
import {
    deferred,
    type FakeServer,
    type Reply,
} from '../../../memfault/test/fakeServer';
import {
    CloudSubStep,
    getCrashReport,
    getCrashReportBaselineDate,
    getSubStep,
    reset,
    setDeviceInfo,
    setDeviceInfoError,
    setDeviceInfoFetching,
    setSubStep,
} from './cloudEvaluateSlice';
import { readDeviceInfo } from './device';
import {
    button,
    createTestStore,
    deviceInfo,
    queryButton,
    renderWithStore,
    settle,
    setupWorld,
    type Store,
    teardownWorld,
    VCOM_INDEX,
} from './test/setup';
import TestCrash from './TestCrash';

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('../../../memfault/test/fakeAuth'),
);
jest.mock('./device');
jest.mock('../../../device/deviceLib');

const POLL_INTERVAL = 5000;
const OLD = '2026-12-01T10:00:00Z';
const NEW = '2026-12-01T10:05:00Z';

const PREPARING = 'Synchronising with the cloud...';
const WAITING = 'Waiting for a crash report';
const TOO_LONG = 'This is taking longer than expected.';
const INSTRUCTIONS = 'Your device will fault, reboot, and disconnect';

const frame = (index: number) => ({
    index,
    function: `function_${index}`,
    file: 'main.c',
    lineno: 10 + index,
    address: '0x0',
    module: 'app',
});

const crash = (date: string, frames = [frame(0), frame(1)]) => ({
    reason: 'Assert',
    title: 'Assert at main',
    captured_date: date,
    frames,
});

const report = (status: string, content?: unknown): Reply => ({
    body: { status, crash: content },
});

const nothing = report('waiting', null);
const oldCrash = report('processed', crash(OLD));
const newCrash = report('processed', crash(NEW));

let server: FakeServer;
let errorReports: () => string[];
let store: Store;

beforeEach(() => {
    ({ server, errorReports } = setupWorld());
    jest.useFakeTimers();
    store = createTestStore();
    store.dispatch(setSubStep(CloudSubStep.TEST_CRASH));
    store.dispatch(setDeviceInfo(deviceInfo));
});

afterEach(() => {
    jest.useRealTimers();
    teardownWorld(server);
});

// No user acts in the same moment in which something else happened. RTK Query
// needs that moment to remove replies which are not used anymore.
const passAMoment = () => act(() => jest.advanceTimersByTimeAsync(1));

const open = async () => {
    await passAMoment();
    const view = renderWithStore(<TestCrash vComIndex={VCOM_INDEX} />, store);
    await settle();
    return view;
};

const click = async (name: string) => {
    await passAMoment();
    fireEvent.click(button(name));
    await settle();
};

/* Waits in steps, because each reply has to be processed before the next
   request is scheduled. */
const wait = async (ms: number) => {
    const step = Math.min(ms, POLL_INTERVAL);
    await act(() => jest.advanceTimersByTimeAsync(step));
    await settle();
    if (ms > step) {
        await wait(ms - step);
    }
};

const requestCount = () => server.requestsTo('crashReport').length;

const expectPolling = async () => {
    const before = requestCount();
    await wait(POLL_INTERVAL);
    expect(requestCount()).toBe(before + 1);
    await wait(2 * POLL_INTERVAL);
    expect(requestCount()).toBe(before + 3);
};

const expectNoPolling = async () => {
    const before = requestCount();
    await wait(4 * POLL_INTERVAL);
    expect(requestCount()).toBe(before);
};

const expectWaiting = () => {
    expect(screen.getByText(WAITING, { exact: false })).toBeInTheDocument();
    expect(button('Continue')).toBeDisabled();
    expect(queryButton('Retry')).not.toBeInTheDocument();
};

const expectCrashShown = () => {
    expect(
        screen.getByText('Information about your crash reached the cloud.'),
    ).toBeInTheDocument();
    expect(button('Continue')).toBeEnabled();
    expect(
        screen.queryByText(WAITING, { exact: false }),
    ).not.toBeInTheDocument();
};

const expectErrorScreen = (message: string) => {
    expect(screen.getByText(message, { exact: false })).toBeInTheDocument();
    expect(button('Retry')).toBeEnabled();
    expect(button('Skip')).toBeEnabled();
    expect(queryButton('Continue')).not.toBeInTheDocument();
};

describe('baseline', () => {
    it('is prepared first', async () => {
        const reply = deferred<Reply>();
        server.reply('crashReport', reply.promise, nothing);
        await open();

        expect(screen.getByText(PREPARING)).toBeInTheDocument();
        expect(
            screen.queryByText(INSTRUCTIONS, { exact: false }),
        ).not.toBeInTheDocument();
        expect(button('Continue')).toBeDisabled();
        expect(server.requests).toHaveLength(1);
        expect(server.requests[0].url).toContain('device_serial=MFLT1');

        reply.resolve(nothing);
        await settle();

        expect(screen.queryByText(PREPARING)).not.toBeInTheDocument();
        expect(
            screen.getByText(INSTRUCTIONS, { exact: false }),
        ).toBeInTheDocument();
        expectWaiting();
    });

    it.each(['processed', 'symbolicated'])(
        'a %s crash which exists already is not new',
        async status => {
            server.reply('crashReport', report(status, crash(OLD)));
            await open();
            await wait(3 * POLL_INTERVAL);

            expectWaiting();
            expect(getCrashReportBaselineDate(store.getState())).toBe(OLD);
            expect(getCrashReport(store.getState())).toBeUndefined();
        },
    );

    it('any crash is new if there was none', async () => {
        server.reply('crashReport', nothing, oldCrash);
        await open();
        await wait(POLL_INTERVAL);

        expectCrashShown();
        expect(getCrashReportBaselineDate(store.getState())).toBeNull();
    });

    it.each(['waiting', 'processing'])(
        'a crash which is still %s counts as new when it is finished',
        async status => {
            server.reply('crashReport', report(status, crash(OLD)), oldCrash);
            await open();
            await wait(POLL_INTERVAL);

            expectCrashShown();
            expect(getCrashReportBaselineDate(store.getState())).toBeNull();
        },
    );
});

describe('new crash', () => {
    it.each(['processed', 'symbolicated'])(
        'is shown when it is %s',
        async status => {
            server.reply(
                'crashReport',
                oldCrash,
                oldCrash,
                report(status, crash(NEW)),
            );
            await open();
            expectWaiting();
            await wait(2 * POLL_INTERVAL);

            expectCrashShown();
            expect(screen.getByText('Assert')).toBeInTheDocument();
            expect(
                screen.getByText('Assert at main', { exact: false }),
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('listitem').map(i => i.textContent),
            ).toEqual([
                '#0\u2003function_0 (main.c:10)',
                '#1\u2003function_1 (main.c:11)',
            ]);
            expect(
                screen.getByText(new Date(NEW).toLocaleString('en-US'), {
                    exact: false,
                }),
            ).toBeInTheDocument();
            expect(errorReports()).toEqual([]);
        },
    );

    it('stops polling', async () => {
        server.reply('crashReport', oldCrash, newCrash);
        await open();
        await wait(POLL_INTERVAL);

        expectCrashShown();
        await expectNoPolling();
    });

    it.each([0, 1, 50])('is shown with %i frames', async count => {
        const frames = [...Array(count).keys()].map(frame);
        server.reply(
            'crashReport',
            nothing,
            report('processed', crash(NEW, frames)),
        );
        await open();
        await wait(POLL_INTERVAL);

        expectCrashShown();
        expect(screen.queryAllByRole('listitem')).toHaveLength(count);
    });

    it('is stored', async () => {
        server.reply('crashReport', nothing, newCrash);
        await open();
        await wait(POLL_INTERVAL);

        expect(getCrashReport(store.getState())).toEqual({
            reason: 'Assert',
            title: 'Assert at main',
            capturedDate: NEW,
            frames: [frame(0), frame(1)],
        });
    });
});

describe('polling', () => {
    it.each([
        ['no crash', nothing],
        ['a crash with the same date', oldCrash],
        [
            'the same moment in another time zone',
            report('processed', crash('2026-12-01T12:00:00+02:00')),
        ],
        ['an older crash', report('processed', crash('2026-11-30T10:00:00Z'))],
        ['an invalid date', report('processed', crash('not a date'))],
        ['a new crash which is waiting', report('waiting', crash(NEW))],
        ['a new crash in processing', report('processing', crash(NEW))],
        ['processed without crash', report('processed', null)],
        ['symbolicated without crash', report('symbolicated', null)],
        ['processed with missing crash', report('processed')],
        ['an unknown status', report('future', crash(NEW))],
    ])('continues on %s', async (_, reply) => {
        server.reply('crashReport', oldCrash, reply);
        await open();
        await wait(POLL_INTERVAL);

        await expectPolling();
        expectWaiting();
        expect(errorReports()).toEqual([]);
    });

    it('continues until the crash is processed', async () => {
        server.reply(
            'crashReport',
            oldCrash,
            nothing,
            report('processing', null),
            report('processing', crash(NEW)),
            newCrash,
        );
        await open();
        await wait(4 * POLL_INTERVAL);

        expectCrashShown();
    });

    it('waits for the reply before sending the next request', async () => {
        const reply = deferred<Reply>();
        server.reply('crashReport', nothing, reply.promise, nothing);
        await open();
        await wait(POLL_INTERVAL);

        await expectNoPolling();

        reply.resolve(nothing);
        await settle();
        await expectPolling();
    });

    it('starts right after the baseline', async () => {
        await open();

        expect(requestCount()).toBe(2);
    });

    it('waits 5 seconds after each reply', async () => {
        const reply = deferred<Reply>();
        await open();
        await wait(POLL_INTERVAL);
        server.reply('crashReport', reply.promise, nothing);
        await wait(POLL_INTERVAL);
        await wait(3_000);
        reply.resolve(nothing);
        await settle();
        const before = requestCount();

        await wait(POLL_INTERVAL - 1);
        expect(requestCount()).toBe(before);

        await wait(1);
        expect(requestCount()).toBe(before + 1);
    });

    it('continues if the session ends', async () => {
        server.reply('crashReport', oldCrash);
        await open();
        await wait(POLL_INTERVAL);
        act(() => {
            store.dispatch(endMemfaultSession());
        });
        await settle();

        expectWaiting();
        expect(getCrashReportBaselineDate(store.getState())).toBe(OLD);
        await expectPolling();

        server.reply('crashReport', newCrash);
        await wait(POLL_INTERVAL);

        expectCrashShown();
        expect(errorReports()).toEqual([]);
    });

    it('continues with the new serial number if it changes', async () => {
        await open();
        await wait(POLL_INTERVAL);
        act(() => {
            store.dispatch(
                setDeviceInfo({ ...deviceInfo, serialNumber: 'MFLT2' }),
            );
        });
        await settle();
        const before = requestCount();
        await wait(2 * POLL_INTERVAL);

        expect(
            server.requests
                .slice(before)
                .map(({ url }) =>
                    new URL(url).searchParams.get('device_serial'),
                ),
        ).toEqual(['MFLT2', 'MFLT2']);
        expectWaiting();
    });
});

describe.each([
    ['baseline', [] as Reply[]],
    ['later poll', [oldCrash]],
])('failure of the %s', (_phase, before) => {
    it.each([...failures, conflict, unauthorized])(
        'shows an error on %s',
        async (_, reply, detail) => {
            server.reply('crashReport', ...before, reply);
            await open();
            await wait(POLL_INTERVAL);

            expectErrorScreen('Failed to fetch crash report from the cloud');
            expectErrorScreen(detail);
            expect(errorReports()).toHaveLength(1);
            expect(errorReports()[0]).toContain('[Test crash');
            expect(errorReports()[0]).toContain(detail);
            expect(server.requestsTo('token')).toHaveLength(0);

            await expectNoPolling();
            expect(errorReports()).toHaveLength(1);
        },
    );

    // Documents the current behaviour, see REFACTORING_NOTES.md
    it.each(unusableReplies)('shows an error on %s', async (name, reply) => {
        server.reply('crashReport', ...before, reply);
        await open();
        await wait(POLL_INTERVAL);

        expectErrorScreen(
            name === 'invalid JSON'
                ? 'Failed to fetch crash report from the cloud'
                : 'Cannot destructure property',
        );
        expect(errorReports()).toHaveLength(1);
        await expectNoPolling();
    });

    it('shows the error again if Retry fails', async () => {
        server.reply(
            'crashReport',
            ...before,
            { status: 500 },
            { status: 503 },
        );
        await open();
        await wait(POLL_INTERVAL);
        await click('Retry');
        await wait(POLL_INTERVAL);

        expectErrorScreen('(503)');
        expect(errorReports()).toHaveLength(2);
    });

    it('can be skipped', async () => {
        server.reply('crashReport', ...before, { status: 500 });
        await open();
        await wait(POLL_INTERVAL);
        await click('Skip');

        expect(getSubStep(store.getState())).toBe(CloudSubStep.AUTHENTICATE);
    });
});

describe('Retry', () => {
    it('after the baseline failed fetches the baseline', async () => {
        server.reply(
            'crashReport',
            { status: 500 },
            oldCrash,
            oldCrash,
            newCrash,
        );
        await open();
        expect(getCrashReportBaselineDate(store.getState())).toBeUndefined();
        await click('Retry');

        expectWaiting();
        expect(getCrashReportBaselineDate(store.getState())).toBe(OLD);

        await wait(2 * POLL_INTERVAL);
        expectCrashShown();
    });

    it('after a poll failed keeps the baseline', async () => {
        server.reply('crashReport', oldCrash, { status: 500 }, newCrash);
        await open();
        await wait(POLL_INTERVAL);
        expectErrorScreen('(500)');
        await click('Retry');
        await wait(POLL_INTERVAL);

        expect(getCrashReportBaselineDate(store.getState())).toBe(OLD);
        expectCrashShown();
        expect(errorReports()).toHaveLength(1);
    });
});

describe('waiting for a long time', () => {
    const notice = () => screen.queryByText(TOO_LONG);

    it('shows a notice and Skip after 60 seconds', async () => {
        await open();
        await wait(55_000);

        expect(notice()).not.toBeInTheDocument();
        expect(queryButton('Skip')).not.toBeInTheDocument();

        await wait(5_000);

        expect(notice()).toBeInTheDocument();
        expect(button('Skip')).toBeEnabled();
        await expectPolling();
    });

    it('still shows a crash which arrives later', async () => {
        await open();
        await wait(60_000);
        server.reply('crashReport', newCrash);
        await wait(POLL_INTERVAL);

        expectCrashShown();
        expect(notice()).not.toBeInTheDocument();
        expect(queryButton('Skip')).not.toBeInTheDocument();
    });

    it('starts again after Retry', async () => {
        await open();
        await wait(30_000);
        server.reply('crashReport', { status: 500 }, nothing);
        await wait(POLL_INTERVAL);
        await click('Retry');
        await wait(50_000);

        expect(notice()).not.toBeInTheDocument();

        await wait(15_000);

        expect(notice()).toBeInTheDocument();
    });

    it('offers a Skip which works', async () => {
        await open();
        await wait(60_000);
        await click('Skip');

        expect(getSubStep(store.getState())).toBe(CloudSubStep.AUTHENTICATE);
    });

    it('does not show the notice while an error is shown', async () => {
        server.reply('crashReport', nothing, { status: 500 });
        await open();
        await wait(70_000);

        expectErrorScreen('(500)');
        expect(notice()).not.toBeInTheDocument();
    });

    it('keeps the notice during an error and after Retry', async () => {
        await open();
        await wait(60_000);
        server.reply('crashReport', { status: 500 }, nothing);
        await wait(POLL_INTERVAL);

        expectErrorScreen('(500)');
        expect(notice()).toBeInTheDocument();

        await click('Retry');

        expectWaiting();
        expect(notice()).toBeInTheDocument();
        expect(button('Skip')).toBeEnabled();
    });

    it('also counts the time of reading the device information', async () => {
        store.dispatch(setDeviceInfoFetching());
        await open();
        await wait(60_000);

        expect(notice()).toBeInTheDocument();
        expect(button('Skip')).toBeEnabled();
        expect(button('Continue')).toBeDisabled();
    });

    it('also counts the time of preparing the baseline', async () => {
        server.reply('crashReport', deferred<Reply>().promise);
        await open();
        await wait(60_000);

        expect(screen.getByText(PREPARING)).toBeInTheDocument();
        expect(notice()).toBeInTheDocument();
        expect(requestCount()).toBe(1);
    });

    it('starts again after returning', async () => {
        const view = await open();
        await wait(60_000);
        view.unmount();
        await open();

        expect(notice()).not.toBeInTheDocument();
        await wait(60_000);
        expect(notice()).toBeInTheDocument();
    });
});

describe('navigation', () => {
    it('leaving while the baseline is loading stops everything', async () => {
        const reply = deferred<Reply>();
        server.reply('crashReport', reply.promise);
        const view = await open();
        view.unmount();
        reply.resolve(oldCrash);
        await settle();

        expect(getCrashReportBaselineDate(store.getState())).toBeUndefined();
        expect(errorReports()).toEqual([]);
        await expectNoPolling();
    });

    it('leaving during a poll stops everything', async () => {
        const reply = deferred<Reply>();
        server.reply('crashReport', oldCrash, reply.promise);
        const view = await open();
        await wait(POLL_INTERVAL);
        view.unmount();
        reply.resolve(newCrash);
        await settle();

        expect(getCrashReport(store.getState())).toBeUndefined();
        expect(errorReports()).toEqual([]);
        await expectNoPolling();
    });

    it('leaving between two polls stops polling', async () => {
        const view = await open();
        await wait(POLL_INTERVAL);
        view.unmount();

        await expectNoPolling();
        expect(errorReports()).toEqual([]);
    });

    it('leaving removes the replies from the store', async () => {
        const view = await open();
        await wait(POLL_INTERVAL);
        view.unmount();
        await wait(1);

        expect(store.getState().crashReportApi.queries).toEqual({});
    });

    it('returning keeps the baseline', async () => {
        server.reply('crashReport', oldCrash);
        const view = await open();
        view.unmount();
        server.reply('crashReport', newCrash);
        await open();
        await wait(POLL_INTERVAL);

        expect(getCrashReportBaselineDate(store.getState())).toBe(OLD);
        expectCrashShown();
    });

    it('returning while the baseline is loading starts again', async () => {
        const lateReply = deferred<Reply>();
        server.reply('crashReport', lateReply.promise, oldCrash);
        const view = await open();
        view.unmount();
        await open();

        expect(getCrashReportBaselineDate(store.getState())).toBe(OLD);

        lateReply.resolve(newCrash);
        await settle();

        expectWaiting();
        expect(getCrashReportBaselineDate(store.getState())).toBe(OLD);
        await expectPolling();
    });

    it('a late reply for the previous device is ignored', async () => {
        const lateReply = deferred<Reply>();
        server.reply('crashReport', lateReply.promise, nothing);
        const view = await open();
        view.unmount();
        store.dispatch(reset());
        store.dispatch(setDeviceInfo({ ...deviceInfo, serialNumber: 'MFLT2' }));
        await open();
        lateReply.resolve(newCrash);
        await settle();

        expectWaiting();
        expect(getCrashReportBaselineDate(store.getState())).toBeNull();
        expect(getCrashReport(store.getState())).toBeUndefined();
    });

    it.each([
        ['baseline', [] as Reply[], undefined],
        ['later poll', [oldCrash], OLD],
    ])(
        'returning after the %s failed tries again',
        async (_, before, baseline) => {
            server.reply('crashReport', ...before, { status: 500 });
            const view = await open();
            await wait(POLL_INTERVAL);
            expectErrorScreen('(500)');
            expect(getCrashReportBaselineDate(store.getState())).toBe(baseline);
            view.unmount();
            server.reply('crashReport', oldCrash);
            await open();

            expectWaiting();
            expect(getCrashReportBaselineDate(store.getState())).toBe(OLD);
            expect(errorReports()).toHaveLength(1);
            await expectPolling();
        },
    );

    it('returning after a crash shows it without requests', async () => {
        server.reply('crashReport', oldCrash, newCrash);
        const view = await open();
        await wait(POLL_INTERVAL);
        view.unmount();
        await open();

        expectCrashShown();
        await expectNoPolling();
    });

    it('a new run does not use the crash of the previous run', async () => {
        server.reply('crashReport', oldCrash);
        const view = await open();
        view.unmount();
        // The previous run ends, a crash happens, then the next run starts
        store.dispatch(reset());
        store.dispatch(setDeviceInfo(deviceInfo));
        server.reply('crashReport', newCrash);
        await open();
        await wait(POLL_INTERVAL);

        expectWaiting();
        expect(getCrashReportBaselineDate(store.getState())).toBe(NEW);
    });

    it('Continue and Back change the sub-step', async () => {
        server.reply('crashReport', nothing, newCrash);
        await open();
        await wait(POLL_INTERVAL);

        await click('Continue');
        expect(getSubStep(store.getState())).toBe(CloudSubStep.AUTHENTICATE);

        await click('Back');
        expect(getSubStep(store.getState())).toBe(CloudSubStep.TEST_CRASH);
    });
});

describe('device information', () => {
    it('sends no requests while it is loading', async () => {
        store.dispatch(setDeviceInfoFetching());
        await open();

        expect(
            screen.getByText('Reading device information…'),
        ).toBeInTheDocument();
        await expectNoPolling();
        expect(server.requests).toHaveLength(0);

        act(() => {
            store.dispatch(setDeviceInfo(deviceInfo));
        });
        await settle();

        expectWaiting();
    });

    it('can be read again after a failure', async () => {
        store.dispatch(setDeviceInfoError('No reply from the device'));
        await open();

        expectErrorScreen('No reply from the device');
        expect(server.requests).toHaveLength(0);

        await click('Retry');

        expect(readDeviceInfo).toHaveBeenCalledTimes(1);
        expectWaiting();
    });

    it('cannot be skipped after a failure if there is a crash', async () => {
        server.reply('crashReport', nothing, newCrash);
        await open();
        await wait(POLL_INTERVAL);
        act(() => {
            store.dispatch(setDeviceInfoError('No reply from the device'));
        });

        expect(
            screen.getByText('No reply from the device'),
        ).toBeInTheDocument();
        expect(button('Retry')).toBeEnabled();
        expect(queryButton('Skip')).not.toBeInTheDocument();
        expect(queryButton('Continue')).not.toBeInTheDocument();
    });
});
